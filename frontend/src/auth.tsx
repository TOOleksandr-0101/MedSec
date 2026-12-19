import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { request, ApiError, invalidateSessionRequests } from "./api";
import type { User } from "./types";
interface Session {
  user: User | null;
  loading: boolean;
  message: string;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  retry: () => void;
}
const AuthContext = createContext<Session | null>(null);
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    request<{ user: User }>("/auth/me", { signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return;
        setUser(data.user);
        setMessage("");
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && error.status === 401) setMessage("");
        else
          setMessage(
            "Cannot connect to MedSec. Check that the backend is running.",
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    const expire = () => {
      invalidateSessionRequests();
      setUser(null);
      setMessage("Your session has ended. Please sign in again.");
    };
    window.addEventListener("medsec:session-expired", expire);
    return () => {
      controller.abort();
      window.removeEventListener("medsec:session-expired", expire);
    };
  }, [attempt]);
  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let checking = false;
    async function revalidate() {
      if (checking || controller.signal.aborted) return;
      checking = true;
      try {
        const response = await request<{ user: User }>("/auth/me", {
          signal: controller.signal,
        });
        if (!controller.signal.aborted && response.user.id !== user!.id) {
          invalidateSessionRequests();
          setUser(response.user);
        }
      } catch (error) {
        if (
          !controller.signal.aborted &&
          error instanceof ApiError &&
          error.status === 401
        ) {
          window.dispatchEvent(new Event("medsec:session-expired"));
        }
      } finally {
        checking = false;
        clearTimeout(timer);
        if (!controller.signal.aborted) timer = setTimeout(revalidate, 15000);
      }
    }
    const resume = () => {
      void revalidate();
    };
    window.addEventListener("pageshow", resume);
    window.addEventListener("focus", resume);
    timer = setTimeout(revalidate, 15000);
    return () => {
      controller.abort();
      clearTimeout(timer);
      window.removeEventListener("pageshow", resume);
      window.removeEventListener("focus", resume);
    };
  }, [user?.id]);
  async function login(email: string, password: string) {
    invalidateSessionRequests();
    const data = await request<{ user: User }>("/auth/login", {
      method: "POST",
      body: { email, password },
    });
    setMessage("");
    setUser(data.user);
  }
  async function logout() {
    await request<void>("/auth/logout", { method: "POST" });
    invalidateSessionRequests();
    setUser(null);
    setMessage("");
  }
  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        message,
        login,
        logout,
        retry: () => setAttempt((value) => value + 1),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("Auth provider missing");
  return context;
}
