export function FileLink({ file }: { file: { id: string; fileName: string; missingNote?: string | null } }) {
  if (file.missingNote) return <span className="warn">{file.missingNote}</span>;
  return <a href={`/api/attachments/${file.id}`}>{file.fileName}</a>;
}
