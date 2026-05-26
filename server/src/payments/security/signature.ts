import { createHmac, createVerify } from "crypto";
import type { SignatureVerificationInput, SignatureVerificationResult } from "./types";

export function verifySignature(input: SignatureVerificationInput): SignatureVerificationResult {
  if (input.algorithm === "HMAC-SHA256") {
    const digest = createHmac("sha256", input.secret).update(input.payload).digest("hex");

    return {
      valid: timingSafeEqualString(digest, input.signature),
      algorithm: input.algorithm,
      evaluatedAt: new Date()
    };
  }

  const verifier = createVerify("RSA-SHA256");
  verifier.update(input.payload);
  verifier.end();

  return {
    valid: verifier.verify(input.secret, input.signature, "base64"),
    algorithm: input.algorithm,
    evaluatedAt: new Date()
  };
}

function timingSafeEqualString(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);

  if (left.length !== right.length) {
    return false;
  }

  return left.equals(right);
}
