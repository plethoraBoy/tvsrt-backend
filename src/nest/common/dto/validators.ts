import { registerDecorator, type ValidationOptions } from "class-validator";

/**
 * Money and quantity fields historically accept either a JSON number or a
 * numeric string ("199.00"). Prisma and the money helpers coerce both, so the
 * DTO must accept both rather than stripping/rejecting valid legacy payloads.
 */
export function IsNumericLike(validationOptions?: ValidationOptions): PropertyDecorator {
  return (object: object, propertyName: string | symbol) => {
    registerDecorator({
      name: "isNumericLike",
      target: object.constructor,
      propertyName: String(propertyName),
      options: validationOptions,
      validator: {
        validate(value: unknown): boolean {
          if (typeof value === "number") return Number.isFinite(value);
          if (typeof value === "string") return value.trim() !== "" && Number.isFinite(Number(value));
          return false;
        },
      },
    });
  };
}

/** Integer-valued fields sent by older clients may still be numeric strings. */
export function IsIntegerLike(validationOptions?: ValidationOptions): PropertyDecorator {
  return (object: object, propertyName: string | symbol) => {
    registerDecorator({
      name: "isIntegerLike",
      target: object.constructor,
      propertyName: String(propertyName),
      options: validationOptions,
      validator: {
        validate(value: unknown): boolean {
          if (typeof value === "number") return Number.isInteger(value);
          if (typeof value === "string") return value.trim() !== "" && Number.isInteger(Number(value));
          return false;
        },
      },
    });
  };
}
