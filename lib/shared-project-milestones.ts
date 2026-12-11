import { areProjectMilestonesEnabled } from "@/lib/saved-project-milestones";

export function areSharedProjectMilestonesEnabled(): boolean {
  return areProjectMilestonesEnabled() &&
    process.env.SHARED_PROJECT_MILESTONES_ENABLED === "true" &&
    process.env.SHARED_PROJECT_MILESTONES_DATABASE_READY === "true";
}
