import { z } from "zod";

export const VerificationStatusSchema = z.enum(["verified", "unverified", "unresolved"]);
export type VerificationStatus = z.infer<typeof VerificationStatusSchema>;

export const ResolutionStatusSchema = z.enum(["resolved", "unresolved", "ambiguous"]);
export type ResolutionStatus = z.infer<typeof ResolutionStatusSchema>;

export const PaginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type PaginationQuery = z.infer<typeof PaginationQuerySchema>;

export const ApiErrorSchema = z.object({
  error: z.object({
    code: z.string().min(1),
    message: z.string().min(1),
    details: z.unknown().optional(),
  }),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

export const HealthResponseSchema = z.object({
  status: z.enum(["ok", "degraded"]),
  service: z.string().min(1),
  timestamp: z.string().datetime(),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;
