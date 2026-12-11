/** Small validation helpers used by the auth and contact forms. */

export function isValidPhone(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  return digits.length >= 10 && digits.length <= 15;
}

export function isValidEmail(email) {
  if (!email) return true; // optional field
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email).trim());
}

export function passwordIssues(password) {
  const issues = [];
  const p = String(password || "");
  if (p.length < 8) issues.push("at least 8 characters");
  if (!/[A-Za-z]/.test(p)) issues.push("one letter");
  if (!/\d/.test(p)) issues.push("one number");
  return issues;
}

export function isValidPassword(password) {
  return passwordIssues(password).length === 0;
}

export function describePassword(password) {
  const issues = passwordIssues(password);
  if (!password) return "Use 8+ characters with a letter and a number";
  if (!issues.length) return "Strong password";
  return `Add ${issues.join(", ")}`;
}
