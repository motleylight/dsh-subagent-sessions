import { remember, safeMarkdown } from './reading.js'
import { messageRoute, readMessage } from './model.js'

export const readerLabels = {
  zh: {
    dismiss: '关闭阅读', missed: '已打开会话，未能定位到唯一的消息位置', prev: '上一条', next: '下一条',
    original: '源码', formatted: 'Markdown', copy: '复制全文', copied: '已复制', code: '复制代码', notes: '脚注',
    openChild: '打开子会话', openFrom: '打开发送方', openTo: '打开接收方',
    sender: '发送方', recipient: '接收方',
    loading: '正在读取内容…', unavailable: '无法读取内容，请重新选择消息或打开原会话。', nonText: '打开原会话查看非文本内容',
  },
  en: {
    dismiss: 'Close reader', missed: 'Session opened. A unique message could not be located.', prev: 'Previous message', next: 'Next message',
    original: 'Source', formatted: 'Markdown', copy: 'Copy text', copied: 'Copied', code: 'Copy code', notes: 'Footnotes',
    openChild: 'Open subagent', openFrom: 'Open sender', openTo: 'Open recipient',
    sender: 'From', recipient: 'To',
    loading: 'Loading message…', unavailable: 'Select the message again or open the session.', nonText: 'Open the session for non-text content',
  },
}

// Long bodies defer formatting and skip retained views and text motion.
const shortBodyLimit = 32768

/** Keep navigation and focus stable while the selected message changes. */
export function createReader(React, ui, events) {
  const { useEffect, useLayoutEffect, useMemo, useRef, useState } = React
  const { MarkdownText, useClipboardCopy, IconChevronRightOutlineRegular: Chevron,
    IconCloseOutlineRegular: Close, IconCopyOutlineRegular: Copy, IconCheckOutlineRegular: Done } = ui

  function CopyText({ text, t }) {
    const { copied, onCopy } = useClipboardCopy(text)
    const label = t(copied ? 'copied' : 'copy')
    return <button type="button" className="dst-copy" onClick={onCopy} title={label} aria-label={label}>
      {copied ? <Done size={15} /> : <Copy size={15} />}
    </button>
  }

  // Retain only two previous small Markdown views. Larger bodies remain available as text.
  const Formatted = React.memo(function Formatted({ value, labels }) {
    const markdown = useMemo(() => safeMarkdown(value.displayText ?? value.text), [value])
    return <MarkdownText text={markdown} labels={labels} />
  })

  function useMessage(cache, item, owner) {
    const [loaded, setLoaded] = useState(null)
    const result = cache.get(item) ?? (loaded?.item === item ? loaded.value : null)
    useEffect(() => {
      const hit = cache.get(item)
      if (hit) {
        remember(cache, item, hit)
        return
      }
      const controller = new AbortController()
      const { signal } = controller
      readMessage(events, owner, item, signal).then(value => {
        if (signal.aborted) return
        remember(cache, item, value)
        setLoaded({ item, value })
      }).catch(error => {
        if (signal.aborted) return
        console.warn('Agent map message unavailable', error?.code ?? error?.name)
        setLoaded({ item, value: { failed: true } })
      })
      return () => controller.abort()
    }, [cache, owner, item])
    return result
  }

  return function Reader({ cache, diagram, selected, select, dismiss, go, t }) {
    const item = diagram.rows[selected]
    const { from, to, owner, child } = messageRoute(diagram, item)
    const route = from.label + ' → ' + to.label
    const result = useMessage(cache, item, owner)
    const body = useRef(null)
    const [choice, setChoice] = useState(null)
    const mode = choice?.item === item ? choice.mode : null
    const text = result?.text ?? ''
    const large = text.length > shortBodyLimit
    const source = mode === 'source' || (mode === null && large)
    const position = useRef(0)
    const code = t('code'), success = t('copied'), footnotes = t('notes')
    const labels = useMemo(() => ({ code: { copyLabel: code, copiedLabel: success }, footnotes }), [code, success, footnotes])
    const name = t(item.team ? 'team' : item.kind)
    const closeLabel = t('dismiss')
    const previous = useRef([])
    const showMarkdown = !!(result?.displayText ?? text) && (!source || mode !== null)
    const views = previous.current.filter(view => view.item !== item).slice(-2)
    if (showMarkdown) views.push({ item, value: result })
    useLayoutEffect(() => {
      previous.current = views.filter(view => view.value.text.length <= shortBodyLimit)
    })
    useLayoutEffect(() => {
      body.current.focus({ preventScroll: true })
    }, [])
    useLayoutEffect(() => {
      const el = body.current
      el.scrollTop = position.current * (el.scrollHeight - el.clientHeight)
      position.current = 0
    }, [item, source])
    function switchMode(mode) {
      if (source === (mode === 'source')) return
      const el = body.current
      const range = el.scrollHeight - el.clientHeight
      position.current = range > 0 ? el.scrollTop / range : 0
      setChoice({ item, mode })
    }
    const openButton = (node, key) =>
      <button type="button" className="dst-visit" disabled={item.kind === 'direct' && !result}
        onClick={() => go(node, item.kind === 'direct' ? { item, to, receipt: result } : undefined)}>
        {t(key)}<Chevron size={14} />
      </button>
    const step = (offset, key) => {
      const next = selected + offset
      const disabled = next < 0 || next >= diagram.rows.length
      return <button type="button" title={t(key)} aria-label={t(key)} aria-disabled={disabled}
        onClick={() => { if (!disabled) select(next) }}><Chevron size={16} /></button>
    }
    return <section className={'dst-reader ' + item.kind} aria-label={name}
      onKeyDown={e => {
        if (e.key === 'Escape' && !e.defaultPrevented) {
          e.preventDefault()
          e.stopPropagation()
          dismiss()
        }
      }}>
      <div className="dst-reader-top">
        <strong><i className={'dst-key ' + item.kind} />{name}</strong>
        <time title={new Date(item.time).toLocaleString()}>{new Date(item.time).toLocaleTimeString([], { hourCycle: 'h23' })}</time>
        {text && <div className="dst-switch">
          <button type="button" aria-pressed={!source} onClick={() => switchMode('markdown')}>{t('formatted')}</button>
          <button type="button" aria-pressed={source} onClick={() => switchMode('source')}>{t('original')}</button>
        </div>}
        {text && <CopyText key={selected} text={text} t={t} />}
        <button type="button" className="dst-dismiss" title={closeLabel} aria-label={closeLabel} onClick={dismiss}><Close size={15}/></button>
      </div>
      <div className="dst-route">
        <span>{t('sender')}</span><b title={from.label}>{from.label}</b>
        <span>{t('recipient')}</span><b title={to.label}>{to.label}</b>
      </div>
      <div ref={body} className="dst-doc" data-large={large || undefined} role="region" aria-label={route} tabIndex={0}>
        {views.map(view => <div key={JSON.stringify([view.item.from, view.item.to, view.item.kind, view.item.seq])}
          hidden={view.item !== item || source}>
          <Formatted value={view.value} labels={labels} />
        </div>)}
        {!result ? <div role="status">{t('loading')}</div>
          : result.failed ? <div role="alert">{t('unavailable')}</div>
          : source && text ? <div className="dst-raw">{text}</div>
          : !showMarkdown && t('nonText')}
      </div>
      <div className="dst-reader-bottom">
        <div className="dst-nav">
          {step(-1, 'prev')}<span>{selected + 1} / {diagram.rows.length}</span>{step(1, 'next')}
        </div>
        <div className="dst-visits">
          {child ? openButton(child, 'openChild') : <>{openButton(from, 'openFrom')}{openButton(to, 'openTo')}</>}
        </div>
      </div>
    </section>
  }
}
