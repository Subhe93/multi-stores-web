import { AB_HEAD_SOURCE } from '@/lib/abTesting/headScript';
import {
  AB_DATA_ELEMENT_ID,
  AB_HEAD_ELEMENT_ID,
  serializeAbPayload,
  type AbStorefrontPayload,
} from '@/lib/abTesting/payload';
import { AbExperimentRuntime } from './AbExperimentRuntime.client';

/**
 * A/B experiment of a product page (M181, store app `ab_testing`). Rendered
 * by the product route only, as the first child of the page root and only
 * with a payload: no other route ever outputs these nodes.
 *
 * Output: the payload as inert JSON, the inline script that picks the
 * variant while the parser is still above the product markup (plain
 * `<script>`, not `next/script`: it must block the parser), and a client
 * component that renders nothing (counting, experiment JS, client
 * navigation). The markup is identical for every visitor and is never
 * changed by the script, so hydration always matches.
 */
export function AbExperiment({ payload }: { payload: AbStorefrontPayload }) {
  return (
    <>
      <script
        id={AB_DATA_ELEMENT_ID}
        type="application/json"
        dangerouslySetInnerHTML={{ __html: serializeAbPayload(payload) }}
      />
      <script id={AB_HEAD_ELEMENT_ID} dangerouslySetInnerHTML={{ __html: AB_HEAD_SOURCE }} />
      {/* Only the id: the code travels once, in the JSON element above. */}
      <AbExperimentRuntime experimentId={payload.id} />
    </>
  );
}
