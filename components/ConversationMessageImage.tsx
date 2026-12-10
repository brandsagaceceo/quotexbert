"use client";

export default function ConversationMessageImage({
  conversationId,
  messageId,
}: {
  conversationId: string;
  messageId: string;
}) {
  const url = `/api/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/image`;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" aria-label="Open original conversation photo">
      <img
        src={`${url}?variant=thumbnail`}
        alt="Conversation attachment"
        loading="lazy"
        className="mt-2 max-h-80 max-w-full rounded-lg"
        onError={(event) => {
          const image = event.currentTarget;
          if (image.src.includes("?variant=thumbnail")) image.src = image.src.replace("?variant=thumbnail", "");
        }}
      />
    </a>
  );
}
