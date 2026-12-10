import "dotenv/config";
import { rollbackDatabase } from "./init-db";

function isShortStepsFlag(arg: string): boolean {
  return arg === "--steps" || arg === "-s";
}

function longFormStepsValue(argv: string[]): string | undefined {
  const stepsArg = argv.find((arg) => arg.startsWith("--steps="));
  if (!stepsArg) {
    return undefined;
  }
  return stepsArg.split("=")[1];
}

function shortFormStepsValue(argv: string[]): {
  present: boolean;
  value: string | undefined;
} {
  const shortArgIndex = argv.findIndex(isShortStepsFlag);
  if (shortArgIndex === -1) {
    return { present: false, value: undefined };
  }
  return { present: true, value: argv[shortArgIndex + 1] };
}

function parseSteps(argv: string[]): number {
  const longValue = longFormStepsValue(argv);
  const shortValue = shortFormStepsValue(argv);
  if (longValue === undefined && !shortValue.present) {
    return 1;
  }
  const raw = longValue ?? shortValue.value;
  const parsed = Number.parseInt(raw ?? "", 10);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error("Invalid --steps value. Use a positive integer.");
  }
  return parsed;
}

const steps = parseSteps(process.argv.slice(2));

rollbackDatabase(steps).catch((error) => {
  if (error instanceof Error) {
    console.error(`Rollback failed: ${error.message}`);
  } else {
    console.error("Rollback failed.");
  }
  process.exit(1);
});
