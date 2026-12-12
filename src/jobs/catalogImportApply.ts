import type { TaskConfig } from 'payload'

import { processCatalogBatchChunk } from '@/lib/catalog/catalogImportService'
import { CATALOG_APPLY_CHUNK_SIZE } from '@/lib/catalog/types'

/**
 * Chunked Payload Job for applying staged catalog import batches (`<= 25` rows/step)
 * to keep memory flat within the <= 500 MB container budget (spec 019).
 */
export const catalogImportApplyTask: TaskConfig<'catalog-import-apply'> = {
  slug: 'catalog-import-apply',
  retries: 2,
  inputSchema: [
    {
      name: 'batchId',
      type: 'number',
      required: true,
    },
  ],
  outputSchema: [
    {
      name: 'done',
      type: 'checkbox',
    },
    {
      name: 'processedInStep',
      type: 'number',
    },
    {
      name: 'status',
      type: 'text',
    },
  ],
  handler: async ({ input, req }) => {
    const batchId = Number(input.batchId)
    const result = await processCatalogBatchChunk(req.payload, batchId, CATALOG_APPLY_CHUNK_SIZE)

    if (!result.done && result.status === 'applying') {
      await req.payload.jobs.queue({
        task: 'catalog-import-apply',
        input: { batchId },
        queue: 'default',
      })
    }

    return {
      output: {
        done: result.done,
        processedInStep: result.processedInStep,
        status: result.status,
      },
    }
  },
}
