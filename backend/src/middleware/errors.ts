import type { ErrorRequestHandler, RequestHandler } from "express";
import { ZodError } from "zod";
import { AppError } from "../errors.js";

export const notFoundHandler: RequestHandler = (_req, _res, next) => {
  next(new AppError("NOT_FOUND", "Endpoint not found."));
};

/**
 * Converts every error into the { error } envelope (docs/api.md §1.1).
 * Unknown errors become a generic 500; only the error *class* and request ID are
 * logged — never request bodies, which may contain medical data or passwords.
 */
export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  let appErr: AppError;
  if (err instanceof AppError) {
    appErr = err;
  } else if (err instanceof ZodError) {
    appErr = new AppError(
      "VALIDATION_ERROR",
      "Request validation failed.",
      err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    );
  } else if (err?.type === "entity.parse.failed") {
    appErr = new AppError("VALIDATION_ERROR", "Malformed JSON body.");
  } else if (err?.type === "entity.too.large") {
    appErr = new AppError("VALIDATION_ERROR", "Request body too large.");
  } else if (typeof err?.status === "number" && err.status === 415) {
    // body-parser: unsupported charset / content encoding
    appErr = new AppError("UNSUPPORTED_MEDIA_TYPE", "Unsupported request encoding.");
  } else if (typeof err?.status === "number" && err.status >= 400 && err.status < 500 && err.expose) {
    // other client errors raised by body-parser (e.g. corrupt gzip body)
    appErr = new AppError("VALIDATION_ERROR", "Malformed request body.");
  } else {
    console.error(`[${req.requestId}] Unhandled error: ${err?.name ?? "Error"}`);
    appErr = new AppError("INTERNAL_ERROR", "An unexpected error occurred.");
  }
  res.status(appErr.status).json({
    error: {
      code: appErr.code,
      message: appErr.message,
      requestId: req.requestId,
      ...(appErr.details ? { details: appErr.details } : {}),
    },
  });
};
