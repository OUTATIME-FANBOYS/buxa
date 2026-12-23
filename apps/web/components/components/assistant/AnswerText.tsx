import { answerBlocks, type Span } from './answerBlocks';

const spans = (list: Span[]) =>
  list.map((span, i) => (span.bold ? <strong key={i}>{span.text}</strong> : <span key={i}>{span.text}</span>));

/** An assistant's answer as paragraphs, bullet lists and bold. */
export function AnswerText({ text }: { text: string }) {
  return answerBlocks(text).map((block, i) =>
    block.kind === 'list' ? (
      <ul key={i}>
        {block.items.map((item, j) => (
          <li key={j}>{spans(item)}</li>
        ))}
      </ul>
    ) : (
      <p key={i}>{spans(block.spans)}</p>
    ),
  );
}
