-- New office modules. Values are added on their own so this migration does not use them yet.
-- Managed Postgres 18 already has the public schema, so this file does not create it.
ALTER TYPE "ModuleKey" ADD VALUE 'DELIVERY';
ALTER TYPE "ModuleKey" ADD VALUE 'EMPTY';
