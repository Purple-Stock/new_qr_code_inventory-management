type CsvParseState = {
  rows: string[][];
  currentRow: string[];
  currentField: string;
  inQuotes: boolean;
};

function finishField(state: CsvParseState) {
  state.currentRow.push(state.currentField);
  state.currentField = "";
}

function finishRow(state: CsvParseState) {
  finishField(state);
  state.rows.push(state.currentRow);
  state.currentRow = [];
}

function consumeQuoted(
  state: CsvParseState,
  char: string,
  next: string | undefined
): number {
  if (char !== '"') {
    state.currentField += char;
    return 0;
  }
  if (next === '"') {
    state.currentField += '"';
    return 1;
  }
  state.inQuotes = false;
  return 0;
}

function consumeUnquoted(state: CsvParseState, char: string) {
  if (char === '"') {
    state.inQuotes = true;
    return;
  }
  if (char === ",") {
    finishField(state);
    return;
  }
  if (char === "\n") {
    finishRow(state);
    return;
  }
  if (char !== "\r") {
    state.currentField += char;
  }
}

export function parseCsv(input: string): string[][] {
  const state: CsvParseState = {
    rows: [],
    currentRow: [],
    currentField: "",
    inQuotes: false,
  };

  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];
    const next = input[index + 1];
    if (state.inQuotes) {
      index += consumeQuoted(state, char, next);
      continue;
    }
    consumeUnquoted(state, char);
  }

  finishRow(state);
  return state.rows.filter((row) => row.some((cell) => cell.trim() !== ""));
}
