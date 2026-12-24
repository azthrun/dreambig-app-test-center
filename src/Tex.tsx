import katex from 'katex'
import 'katex/dist/katex.min.css'

const MATH = /(\$\$[\s\S]+?\$\$|\$[^$]+?\$)/g

function renderMath(src: string): string {
  const display = src.startsWith('$$')
  const tex = src.slice(display ? 2 : 1, display ? -2 : -1)
  return katex.renderToString(tex, { displayMode: display, throwOnError: false })
}

/** Plain text with LaTeX between $...$ (inline) and $$...$$ (display). Newlines become line breaks. */
export function Tex({ text, inline }: { text: string; inline?: boolean }) {
  const lines = text.split('\n')
  const parts = (line: string) =>
    line.split(MATH).map((part, j) =>
      j % 2 === 1 ? <span key={j} dangerouslySetInnerHTML={{ __html: renderMath(part) }} /> : part,
    )
  if (inline) return <span className="tex">{parts(text)}</span>
  const Wrap = 'div'
  return (
    <Wrap className="tex">
      {lines.map((line, i) => (
        <p key={i}>
          {parts(line)}
        </p>
      ))}
    </Wrap>
  )
}
