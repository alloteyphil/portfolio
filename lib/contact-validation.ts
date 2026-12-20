export type ContactFields = {
  name: string;
  email: string;
  subject: string;
  message: string;
};

export type ContactFieldErrors = Partial<Record<keyof ContactFields, string>>;

/** The HTML5 `input[type=email]` pattern, but requiring a dot in the domain. */
const EMAIL_RE =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

/** Single set of rules for the contact form and /api/contact, so the two can't disagree. */
export function validateContactFields(fields: ContactFields): ContactFieldErrors {
  const errors: ContactFieldErrors = {};
  const name = fields.name.trim();
  const email = fields.email.trim();
  const subject = fields.subject.trim();
  const message = fields.message.trim();

  if (name.length < 2) errors.name = "Name must be at least 2 characters.";
  else if (name.length > 100) errors.name = "Name is too long.";

  if (email.length > 320) errors.email = "Email is too long.";
  else if (!EMAIL_RE.test(email)) errors.email = "Enter a valid email address.";

  if (subject.length < 2) errors.subject = "Subject must be at least 2 characters.";
  else if (subject.length > 120) errors.subject = "Subject is too long.";

  if (message.length < 10) errors.message = "Message must be at least 10 characters.";
  else if (message.length > 4000) errors.message = "Message is too long.";

  return errors;
}
