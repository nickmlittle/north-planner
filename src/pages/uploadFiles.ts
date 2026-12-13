/** First dropped file, if this is a file drop. */
export function fileFromDrop(event: DragEvent): File | null {
  return event.dataTransfer?.files?.[0] ?? null
}
