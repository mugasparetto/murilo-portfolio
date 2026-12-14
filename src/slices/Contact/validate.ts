/**
 * The contact form's three fields and what makes them sendable. Shared by the
 * form (./scene/ContactContent.tsx), which checks before it posts, and the
 * route that receives it (src/app/api/contact/route.ts), which cannot trust
 * that it did.
 */

export type ContactFields = {
  name: string;
  email: string;
  message: string;
};

export type ContactField = keyof ContactFields;

export type ContactErrors = Partial<Record<ContactField, string>>;

/** Shortest message worth sending, in characters, once trimmed. */
export const MESSAGE_MIN = 10;

/** Longest accepted value per field, in characters. */
export const CONTACT_LIMITS: Record<ContactField, number> = {
  name: 200,
  email: 320,
  message: 5000,
};

/** Deliberately loose: something@something.tld. The reply is the real check. */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** The fields trimmed, from whatever was posted. Anything missing is empty. */
export function readContactFields(input: unknown): ContactFields {
  const get = (key: ContactField) => {
    const value =
      input && typeof input === "object"
        ? (input as Record<string, unknown>)[key]
        : undefined;
    return typeof value === "string" ? value.trim() : "";
  };

  return { name: get("name"), email: get("email"), message: get("message") };
}

/** What is wrong with each field, worded for the person filling it in. */
export function validateContact(fields: ContactFields): ContactErrors {
  const errors: ContactErrors = {};

  if (!fields.name) errors.name = "Add your name so I know who’s writing.";
  else if (fields.name.length > CONTACT_LIMITS.name)
    errors.name = "That name is too long.";

  if (!fields.email) errors.email = "Add your email so I can reply.";
  else if (
    fields.email.length > CONTACT_LIMITS.email ||
    !EMAIL.test(fields.email)
  )
    errors.email = "That email doesn’t look quite right.";

  if (fields.message.length < MESSAGE_MIN)
    errors.message = "Tell me a little about your project.";
  else if (fields.message.length > CONTACT_LIMITS.message)
    errors.message = `Keep it under ${CONTACT_LIMITS.message} characters.`;

  return errors;
}
