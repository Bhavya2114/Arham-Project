import { z } from 'zod';

export const createMaterialReturnSchema = z
  .object({
    project: z.string().trim().min(1, 'Project ID is required'),
    product: z.string().trim().min(1, 'Product ID is required'),
    quantity: z.coerce.number().positive('Quantity must be greater than 0'),
    destination: z.enum(['INVENTORY', 'PROJECT'], { message: 'Choose where the material goes' }),
    destinationProject: z
      .string()
      .trim()
      .nullable()
      .optional()
      .transform((v) => (v ? v : undefined)),
    returnDate: z
      .string()
      .trim()
      .nullable()
      .optional()
      .transform((v) => (v ? v : undefined)),
  })
  .refine((d) => d.destination !== 'PROJECT' || Boolean(d.destinationProject), {
    message: 'Choose the project to transfer the material to',
    path: ['destinationProject'],
  });

export type CreateMaterialReturnInput = z.infer<typeof createMaterialReturnSchema>;
