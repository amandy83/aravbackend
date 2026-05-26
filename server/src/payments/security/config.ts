import type { SecureConfigurationLoader, SecureConfigLoadResult, EnvironmentSecretValidationResult, EnvironmentSecretRequirement, SecuritySeverity } from "./types";

export class StrictEnvironmentSecretValidator {
  constructor(private readonly requirements: EnvironmentSecretRequirement[]) {}

  validate(env: NodeJS.ProcessEnv): EnvironmentSecretValidationResult {
    const missing: string[] = [];
    const invalid: string[] = [];

    for (const requirement of this.requirements) {
      const value = env[requirement.name];

      if (!value) {
        missing.push(requirement.name);
        continue;
      }

      if (requirement.minLength !== undefined && value.length < requirement.minLength) {
        invalid.push(requirement.name);
      }
    }

    return {
      valid: missing.length === 0 && invalid.length === 0,
      missing,
      invalid,
      severity: determineSeverity(missing, invalid)
    };
  }
}

export class DeterministicSecureConfigurationLoader<T> implements SecureConfigurationLoader<T> {
  constructor(
    private readonly parse: (env: NodeJS.ProcessEnv) => T,
    private readonly validator: StrictEnvironmentSecretValidator
  ) {}

  load(env: NodeJS.ProcessEnv): SecureConfigLoadResult<T> {
    const validation = this.validator.validate(env);

    if (!validation.valid) {
      throw new Error(`Secure configuration validation failed: missing=${validation.missing.join(",")} invalid=${validation.invalid.join(",")}`);
    }

    return {
      config: this.parse(env),
      loadedAt: new Date(),
      validationErrors: []
    };
  }
}

function determineSeverity(missing: string[], invalid: string[]): SecuritySeverity {
  if (missing.length > 0 && invalid.length > 0) {
    return "CRITICAL";
  }

  if (missing.length > 0) {
    return "HIGH";
  }

  if (invalid.length > 0) {
    return "MEDIUM";
  }

  return "LOW";
}
