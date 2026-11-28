import { z } from "zod";

export const OrderDetailResponseSchema = z.object({
  id: z.string(),
  status: z.enum(["pending", "paid", "cancelled"]),
  total: z.number(),
});
export type OrderDetailResponse = z.infer<typeof OrderDetailResponseSchema>;
