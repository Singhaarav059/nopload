// Expose the actual result renderer's image adapter to the browser QA fixture.
import { displayBlob } from "@/components/useDisplayUrl";

Object.assign(window, { decodeDisplayPreview: displayBlob });
