import { describe, expect, test } from 'bun:test'
import { createZip, readZip } from '../src/client/lib/zip'

const encoder = new TextEncoder()
const decoder = new TextDecoder()

describe('zip', () => {
  test('packs and unpacks files', async () => {
    const index = '{\n  "scenes": []\n}'
    const blob = createZip([
      { name: 'inkflow/index.json', data: encoder.encode(index) },
      { name: 'inkflow/scenes/one.json', data: encoder.encode('{"id":"one"}') },
    ])
    const files = await readZip(blob)
    expect(files.size).toBe(2)
    expect(decoder.decode(files.get('inkflow/index.json')!)).toBe(index)
    expect(decoder.decode(files.get('inkflow/scenes/one.json')!)).toBe('{"id":"one"}')
  })

  test('rejects a file that is not a zip', async () => {
    await expect(readZip(new Blob([encoder.encode('hello')]))).rejects.toThrow()
  })
})
