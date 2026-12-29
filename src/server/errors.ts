export class AppError extends Error {
  constructor(public status: number, public code: string, message: string, public fields?: Record<string, string>) { super(message); }
}
export const notFound = () => new AppError(404, 'not_found', 'Not found');
export const conflict = (m: string) => new AppError(409, 'conflict', m);
export const badRequest = (m: string) => new AppError(400, 'bad_request', m);
