declare global {
  namespace Express {
    interface Request {
      /** Correlation id for structured logs. */
      id: string;
    }
  }
}

export {};
