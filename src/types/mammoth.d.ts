declare module "mammoth/mammoth.browser" {
  interface MammothResult {
    value: string;
    messages: unknown[];
  }

  interface MammothInput {
    arrayBuffer: ArrayBuffer;
  }

  export function extractRawText(input: MammothInput): Promise<MammothResult>;
  export function convertToHtml(input: MammothInput): Promise<MammothResult>;

  const mammoth: {
    extractRawText: typeof extractRawText;
    convertToHtml: typeof convertToHtml;
  };
  export default mammoth;
}
