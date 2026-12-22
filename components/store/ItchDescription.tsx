import { itchDescriptionSchema } from "contracts/itch-submissions";

export function ItchDescription({ blocks }: { blocks: unknown }) {
  const parsed = itchDescriptionSchema.safeParse(blocks);
  if (!parsed.success) return null;
  return (
    <div className="space-y-3 break-words text-sm leading-relaxed">
      {parsed.data.map((block, index) =>
        block.type === "paragraph" ? (
          <p key={index}>{block.text}</p>
        ) : (
          // Keep the original animated raster. Never pass imported markup to the renderer.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={index}
            src={block.url}
            alt={block.alt ?? ""}
            loading="lazy"
            referrerPolicy="no-referrer"
            className="block h-auto max-w-full rounded-lg"
          />
        ),
      )}
    </div>
  );
}
