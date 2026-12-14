BEGIN;
CREATE TABLE "inspiration_image_objects" (
  "pathname" TEXT NOT NULL,
  "ownerId" TEXT NOT NULL,
  "state" VARCHAR(16) NOT NULL DEFAULT 'pending',
  "nextCheckAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "inspiration_image_objects_pkey" PRIMARY KEY ("pathname"),
  CONSTRAINT "inspiration_image_objects_state_check" CHECK ("state" IN ('pending', 'attached', 'deleting'))
);
CREATE INDEX "inspiration_image_objects_nextCheckAt_idx" ON "inspiration_image_objects"("nextCheckAt");
CREATE INDEX "inspiration_image_objects_ownerId_idx" ON "inspiration_image_objects"("ownerId");

-- Gallery writes must be stopped while existing gallery objects are inventoried.
LOCK TABLE "inspiration_posts", "inspiration_post_images" IN SHARE MODE;
INSERT INTO "inspiration_image_objects" ("pathname", "ownerId", "state", "nextCheckAt")
SELECT p."imagePath", p."authorId", 'attached', CURRENT_TIMESTAMP
FROM "inspiration_posts" p
WHERE p."imagePath" IS NOT NULL AND EXISTS (
  SELECT 1 FROM "inspiration_post_images" i WHERE i."postId" = p."id"
)
UNION
SELECT i."imagePath", p."authorId", 'attached', CURRENT_TIMESTAMP
FROM "inspiration_post_images" i JOIN "inspiration_posts" p ON p."id" = i."postId";
COMMIT;
