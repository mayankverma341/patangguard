export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message?: string,
  ) {
    super(message ?? code);
    this.name = "AppError";
  }
}

export const notFound = () => new AppError(404, "not_found");
export const forbidden = () => new AppError(403, "forbidden");
export const conflict = (code: string) => new AppError(409, code);
export const badRequest = (code: string, message?: string) => new AppError(400, code, message);
