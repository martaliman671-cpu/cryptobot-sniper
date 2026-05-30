const PASSWORD_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%";

export function generateTemporaryPassword(length = 14): string {
  const size = Math.max(10, length);
  const bytes = crypto.getRandomValues(new Uint8Array(size));
  let password = "";
  for (let index = 0; index < bytes.length; index += 1) {
    const value = bytes[index];
    password += PASSWORD_ALPHABET[value % PASSWORD_ALPHABET.length];
  }
  return password;
}
