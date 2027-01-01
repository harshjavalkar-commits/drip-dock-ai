import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { findUnusedPhotos, removeUnusedPhotos } from "@/lib/sync";

const files = (count: number) => `${count} ${count === 1 ? "file" : "files"}`;

/** Photos left from pieces deleted before 0.14. Shown only while there are any. */
export function UnusedPhotos({ userId }: { userId: string }) {
  const queryClient = useQueryClient();
  const { data: unused = [] } = useQuery({
    queryKey: ["unused-photos", userId],
    queryFn: () => findUnusedPhotos(userId),
    staleTime: 60_000,
  });
  const remove = useMutation({
    mutationFn: () => removeUnusedPhotos(userId),
    onSuccess: (count) => toast.success(`${files(count)} deleted`),
    onError: (error: Error) => toast.error("Couldn't delete them", { description: error.message }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["unused-photos"] }),
  });
  if (!unused.length) return null;
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <button className="row w-full font-medium" disabled={remove.isPending}>
          <span className="flex-1 text-left">Unused photos</span>
          <span className="text-muted-foreground">
            {remove.isPending ? "Deleting…" : files(unused.length)}
          </span>
        </button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {files(unused.length)}?</AlertDialogTitle>
          <AlertDialogDescription>
            They belong to pieces you deleted earlier, and nothing in your wardrobe uses them. It
            can&apos;t be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            onClick={() => remove.mutate()}
          >
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
