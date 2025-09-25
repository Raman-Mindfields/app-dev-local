// frontend/src/components/AnswerParser.tsx
import React from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import DOMPurify from 'dompurify'
import { cloneDeep } from 'lodash'
import type { AskResponse, Citation } from '../../api'

export type ParsedAnswer = {
  citations: Citation[]
  markdownFormatText: string
  generated_chart: string | null
} | null

// assign part_index for multi-part documents (Map key allows undefined)
export const enumerateCitations = (citations: Citation[]) => {
  const filepathMap = new Map<string | undefined, number>()
  for (const citation of citations) {
    const filepath = (citation as any).filepath as string | undefined
    let part_i = 1
    const mapKey = filepath ?? undefined
    if (filepathMap.has(mapKey)) {
      part_i = (filepathMap.get(mapKey) ?? 0) + 1
    }
    filepathMap.set(mapKey, part_i)
    ;(citation as any).part_index = part_i
  }
  return citations
}

// helper: normalize/clean snippet text
const normalizeSnippet = (raw?: string, max = 250) => {
  if (!raw) return ''
  // normalize newlines and trim
  let s = raw.replace(/\r\n|\r/g, '\n')
  s = s
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean)
    .join(' ')
  // strip non-printable characters
  s = s.replace(/[^\x20-\x7E]/g, '')
  // drop long ALLCAPS tokens (likely OCR/artifact)
  s = s.replace(/\b[A-Z]{8,}\b/g, '')
  // remove repeated punctuation/underscores
  s = s.replace(/[_\-\*\=]{2,}/g, ' ')
  s = s.replace(/\.{3,}/g, '... ')
  s = s.replace(/\s+/g, ' ').trim()
  if (s.length > max) s = s.substring(0, max).trim() + '...'
  return s
}

// safe helper to get metadata as object (or undefined)
const parseMetadata = (meta: unknown): Record<string, any> | undefined => {
  if (!meta) return undefined
  if (typeof meta === 'object') return meta as Record<string, any>
  if (typeof meta === 'string') {
    try {
      const parsed = JSON.parse(meta)
      if (typeof parsed === 'object' && parsed !== null) return parsed as Record<string, any>
    } catch {
      // not JSON — return raw string in object for fallback access
      return { raw: meta }
    }
  }
  return undefined
}

const extractFromChunks = (obj: any): string | null => {
  if (!obj) return null
  const possibleArrays = ['chunks', 'pieces', 'segments', 'page_chunks', 'pages', 'content_chunks']
  for (const name of possibleArrays) {
    const arr = obj[name]
    if (Array.isArray(arr) && arr.length > 0) {
      const texts: string[] = []
      for (const item of arr) {
        if (!item) continue
        if (typeof item === 'string') texts.push(item)
        else if (typeof item.text === 'string') texts.push(item.text)
        else if (typeof item.content === 'string') texts.push(item.content)
        else if (typeof item.page_content === 'string') texts.push(item.page_content)
      }
      if (texts.length > 0) return texts.join(' ')
    }
  }
  return null
}

/**
 * parseAnswer: safely extract citations and return parsed answer
 */
export function parseAnswer(answer: AskResponse): ParsedAnswer {
  if (typeof answer.answer !== 'string') return null

  let answerText = answer.answer
  const citationLinks = answerText.match(/\[(doc\d+)]/g) // e.g. [doc1]

  const lengthDocN = '[doc'.length

  const filteredCitations: Citation[] = []
  let citationReindex = 0

  citationLinks?.forEach(link => {
    const citationIndex = link.slice(lengthDocN, link.length - 1) // "3" from "[doc3]"
    const idx = Number(citationIndex) - 1
    const rawCitation = answer.citations?.[idx] as Citation | undefined
    if (!rawCitation) return

    // avoid duplicates by original doc index
    if (filteredCitations.find(c => String((c as any).id) === citationIndex)) return

    // replace inline marker with a lightweight superscript marker
    answerText = answerText.replaceAll(link, `^${++citationReindex}^`)

    const citation = cloneDeep(rawCitation) as Citation
    ;(citation as any).id = citationIndex
    ;(citation as any).reindex_id = citationReindex.toString()

    // Try to produce a readable displayTitle and preview
    const meta = parseMetadata((citation as any).metadata)

    const filename = ((citation as any).filepath ?? (citation as any).filename ?? '') as string
    const filenameOnly = filename ? (filename.split('/').pop() ?? filename.split('\\').pop() ?? filename) : ''

    const displayTitle =
      (meta && typeof meta.title === 'string' && meta.title.trim()) ||
      (meta && typeof meta.source === 'string' && meta.source.trim()) ||
      ((citation as any).title && String((citation as any).title).trim()) ||
      filenameOnly ||
      `Citation ${citationReindex}`

    // Build candidate raw text from many potential fields
    const rawPieces: string[] = []
    const cAny = citation as any

    const topFields = [
      'text',
      'excerpt',
      'page_content',
      'content',
      'summary',
      'body',
      'page_text',
      'snippet',
      'textSnippet',
      'ocr_text',
      'raw_text',
      'full_text'
    ]
    for (const f of topFields) {
      if (typeof cAny[f] === 'string' && cAny[f].trim()) rawPieces.push(cAny[f].trim())
    }

    // arrays / chunks
    const chunkText = extractFromChunks(cAny)
    if (chunkText) rawPieces.push(chunkText)

    // metadata-derived fields
    if (meta) {
      const metaFields = ['text', 'summary', 'content', 'source', 'url', 'raw', 'title']
      for (const mf of metaFields) {
        if (typeof meta[mf] === 'string' && meta[mf].trim()) rawPieces.push(meta[mf].trim())
      }
      const nestedChunk = extractFromChunks(meta)
      if (nestedChunk) rawPieces.push(nestedChunk)
    } else if (typeof (citation as any).metadata === 'string') {
      rawPieces.push((citation as any).metadata)
    }

    if (typeof cAny.source === 'string' && cAny.source.trim()) rawPieces.push(cAny.source.trim())
    if (typeof cAny.id === 'string' && cAny.id.trim()) rawPieces.push(cAny.id.trim())

    const candidate = rawPieces.filter(Boolean).join(' ').trim()
    const cleanedCandidate = normalizeSnippet(candidate, 500)

    ;(citation as any).displayTitle = displayTitle
    ;(citation as any).preview = cleanedCandidate
    ;(citation as any).sourceUrl = (meta && (meta.url || meta.source)) || ''

    filteredCitations.push(citation)
  })

  // ensure part_index is set for multi-part docs
  const enumerated = enumerateCitations(filteredCitations)

  return {
    citations: enumerated,
    markdownFormatText: answerText,
    generated_chart: answer.generated_chart
  }
}

export default parseAnswer
