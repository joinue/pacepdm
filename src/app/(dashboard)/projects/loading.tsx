import { PageContainer } from "@/components/ui/page-container";
import { PageHeaderSkeleton } from "@/components/ui/page-skeleton";
import { BoardSkeleton } from "./components/board-skeleton";

export default function ProjectsLoading() {
  return (
    <PageContainer>
      <PageHeaderSkeleton actions />
      <BoardSkeleton />
    </PageContainer>
  );
}
