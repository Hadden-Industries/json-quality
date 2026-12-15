export declare const indentWidth: number;
/** Describe the fixed writer layout. Callers receive an independent snapshot. */
export declare function jsonFormatOptions(): Promise<{
  tabWidth: number;
  useTabs: boolean;
  endOfLine: string;
  trailingComma: string;
}>;
