INSERT INTO inspiration_posts
  (id, slug, "authorId", title, caption, category, "imageAlt", "imageRightsSource", "imagePath", "updatedAt")
VALUES
  ('gallery-fixture', 'gallery-fixture', 'launch-homeowner', 'Room', 'Room', 'painting', 'Room', 'owned',
   'inspiration-submissions/launch-homeowner/main.webp', now());

INSERT INTO inspiration_post_images (id, "postId", position, "imagePath")
VALUES ('gallery-extra', 'gallery-fixture', 1, 'inspiration-submissions/launch-homeowner/extra.webp');
