import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { request, ApiError } from "./api";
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
      setUser(null);
      setMessage("Your session has ended. Please sign in again.");
    };
    window.addEventListener("medsec:session-expired", expire);
    return () => {
      controller.abort();
      window.removeEventListener("medsec:session-expired", expire);
    };
  }, [attempt]);
  async function login(email: string, password: string) {
    const data = await request<{ user: User }>("/auth/login", {
      method: "POST",
      body: { email, password },
    });
    setMessage("");
    setUser(data.user);
  }
  async function logout() {
    await request<void>("/auth/logout", { method: "POST" });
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
