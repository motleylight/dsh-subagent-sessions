import { parse, postprocess, preprocess } from 'micromark'
import { gfm } from 'micromark-extension-gfm'

// Only actual Markdown images trigger a rewrite. Code, escaped punctuation and
// ordinary exclamation marks keep their original spelling, even across lines.
export function safeMarkdown(text) {
  if (!text.includes('![')) return text
  const parser = parse({ extensions: [gfm({ singleTilde: false })] })
  const tokens = postprocess(parser.document().write(preprocess()(text, 'utf8', true)))
  const parts = []
  let start = 0
  for (const [event, token] of tokens) {
    if (event !== 'enter' || token.type !== 'image') continue
    const offset = token.start.offset
    parts.push(text.slice(start, offset), '\\!\\[')
    start = offset + 2
  }
  return start ? parts.join('') + text.slice(start) : text
}

/** Rows belong to a single immutable index. Refresh and dialog close discard the map. */
export function remember(cache, item, value) {
  cache.delete(item)
  cache.set(item, value)
  if (cache.size > 12) cache.delete(cache.keys().next().value)
}
