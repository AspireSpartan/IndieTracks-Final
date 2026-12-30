import "server-only";
import { z } from "zod";

const schema = z
  .object({
    DATABASE_URL: z.string().min(1),
    BETTER_AUTH_SECRET: z.string().min(32, "Run `npm run setup`, or use at least 32 random characters"),
    BETTER_AUTH_URL: z.url(),
    STORAGE_DRIVER: z.enum(["local", "supabase"]).default("local"),
    STORAGE_LOCAL_DIR: z.string().default("./storage"),
    SUPABASE_URL: z.string().optional(),
    SUPABASE_SECRET_KEY: z.string().optional(),
    SUPABASE_BUCKET: z.string().default("tracks"),
    RESEND_API_KEY: z.string().optional(),
    EMAIL_FROM: z.string().optional(),
  })
  .refine((e) => e.STORAGE_DRIVER !== "supabase" || (e.SUPABASE_URL && e.SUPABASE_SECRET_KEY), {
    message: "STORAGE_DRIVER=supabase needs SUPABASE_URL and SUPABASE_SECRET_KEY",
  })
  .refine((e) => Boolean(e.RESEND_API_KEY) === Boolean(e.EMAIL_FROM), {
    message: "Sending email needs both RESEND_API_KEY and EMAIL_FROM",
  });

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  throw new Error(`Environment is not set up. See .env.example.\n${z.prettifyError(parsed.error)}`);
}

export const env = parsed.data;
