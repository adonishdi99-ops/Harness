import type { z } from "zod";
import type { SegmentSchema } from "../../scene.schema.ts";
export type Segment = z.infer<typeof SegmentSchema>;
export type TemplateProps = { seg: Segment };
