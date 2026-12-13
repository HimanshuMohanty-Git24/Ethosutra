// Types for the module scripts/compile-schema.mjs generates (an Ajv standalone validator).
import type { ErrorObject } from 'ajv/dist/2020';

export const SCHEMA_FINGERPRINT: string;
export declare function validate(data: unknown): boolean;
export declare namespace validate {
  let errors: ErrorObject[] | null | undefined;
}
export default validate;
