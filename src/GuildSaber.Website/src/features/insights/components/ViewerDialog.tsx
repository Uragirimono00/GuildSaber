import { AlertDialog, AlertDialogContent } from "@/components/ui/alert-dialog"
import { useViewerStore } from "@/features/insights/stores/viewerStore"
import { useRef, type RefObject } from "react"
import { useOnClickOutside } from "usehooks-ts"

/** Map preview / replay in a dialog. Closes on a click outside or Escape. */
const ViewerDialog = () => {
  const { url, closeViewer } = useViewerStore()
  const ref = useRef<HTMLDivElement>(null)
  useOnClickOutside(ref as RefObject<HTMLDivElement>, closeViewer)

  return (
    <AlertDialog open={url !== null} onOpenChange={(open) => !open && closeViewer()}>
      <AlertDialogContent ref={ref} className="aspect-video min-w-2/3 overflow-hidden p-0">
        {url && <iframe allow="fullscreen; autoplay" width="100%" height="100%" src={url} />}
      </AlertDialogContent>
    </AlertDialog>
  )
}

export default ViewerDialog
