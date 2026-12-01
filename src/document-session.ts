export interface TextFormat {
  encoding: string;
  bom: boolean;
  newline: string;
  mixed?: boolean;
}
export interface Draft {
  text: string;
  name: string;
  dirty?: boolean;
  sessionId?: string;
  format?: TextFormat;
}
export interface OpenedDocument extends Draft {
  version: string;
  sessionId: string;
  format: TextFormat;
}

export async function confirmReplacement(
  dirty: boolean,
  prompt: (() => Promise<number>) | undefined,
  save: () => Promise<boolean>,
) {
  if (!dirty) return true;
  if (!prompt)
    return confirm("当前内容尚未保存到文件。继续将替换当前草稿，是否继续？");
  const choice = await prompt();
  return choice === 1 || (choice === 0 && (await save()));
}
