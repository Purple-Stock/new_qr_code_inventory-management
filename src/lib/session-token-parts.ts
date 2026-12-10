export function sessionTokenParts(
  token: string
): { encodedPayload: string; signature: string } | null {
  const [encodedPayload, signature] = token.split(".");
  if (!encodedPayload || !signature) {
    return null;
  }
  return { encodedPayload, signature };
}
