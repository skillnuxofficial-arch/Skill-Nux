import React from 'react';

// Safely renders simple markdown (**bold**, `code`, *italic*, and newlines) without dangerouslySetInnerHTML
export default function ChatMessageText({ text }) {
  const safeText = String(text ?? '');
  const lines = safeText.split('\n');

  const renderInline = (line, lineIdx) => {
    const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g);
    return parts.map((part, i) => {
      if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
        return <strong key={`${lineIdx}-${i}`}>{part.slice(2, -2)}</strong>;
      }
      if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
        return (
          <code
            key={`${lineIdx}-${i}`}
            style={{
              background: 'rgba(255,255,255,0.1)',
              padding: '1px 5px',
              borderRadius: '4px',
              fontSize: '0.9em',
            }}
          >
            {part.slice(1, -1)}
          </code>
        );
      }
      if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
        return <em key={`${lineIdx}-${i}`}>{part.slice(1, -1)}</em>;
      }
      return <React.Fragment key={`${lineIdx}-${i}`}>{part}</React.Fragment>;
    });
  };

  return (
    <>
      {lines.map((line, idx) => (
        <React.Fragment key={idx}>
          {renderInline(line, idx)}
          {idx < lines.length - 1 && <br />}
        </React.Fragment>
      ))}
    </>
  );
}
