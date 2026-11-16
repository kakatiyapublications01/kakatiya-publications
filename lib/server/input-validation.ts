/**
 * Small, dependency-free input validators for privileged Server Actions.
 * Validation failures carry a safe message that may be returned to the client.
 */

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}

export function requiredString(
  value: unknown,
  field: string,
  maxLength: number
): string {
  if (typeof value !== "string") {
    throw new ValidationError(`${field} is required.`);
  }

  const trimmed = value.trim();
  if (!trimmed) {
    throw new ValidationError(`${field} is required.`);
  }
  if (trimmed.length > maxLength) {
    throw new ValidationError(`${field} is too long.`);
  }

  return trimmed;
}

export function optionalString(
  value: unknown,
  field: string,
  maxLength: number
): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") {
    throw new ValidationError(`${field} must be text.`);
  }

  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    throw new ValidationError(`${field} is too long.`);
  }

  return trimmed;
}

export function optionalUrl(
  value: unknown,
  field: string,
  maxLength = 2048
): string | undefined {
  const raw = optionalString(value, field, maxLength);
  if (raw === undefined || raw === "") return raw;

  if (raw.startsWith("/")) return raw;
  if (!/^https?:\/\//i.test(raw)) {
    throw new ValidationError(`${field} must be an http(s) URL.`);
  }

  try {
    new URL(raw);
  } catch {
    throw new ValidationError(`${field} must be a valid URL.`);
  }

  return raw;
}

export function optionalBoolean(
  value: unknown,
  field: string
): boolean | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "boolean") {
    throw new ValidationError(`${field} must be true or false.`);
  }
  return value;
}

export function requiredId(value: unknown, field = "ID"): string {
  return requiredString(value, field, 200);
}

export function optionalEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  field: string
): T | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string" || !allowed.includes(value as T)) {
    throw new ValidationError(`${field} is invalid.`);
  }
  return value as T;
}
