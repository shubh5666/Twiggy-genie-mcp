CREATE TABLE "GroupOrder" (
  "id" TEXT NOT NULL,
  "shareToken" TEXT NOT NULL,
  "hostUserId" TEXT NOT NULL,
  "restaurantId" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GroupOrder_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "GroupItem" (
  "id" TEXT NOT NULL,
  "groupId" TEXT NOT NULL,
  "addedByUserId" TEXT NOT NULL,
  "dishId" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL,
  CONSTRAINT "GroupItem_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "GroupOrder_shareToken_key" ON "GroupOrder"("shareToken");
CREATE INDEX "GroupOrder_hostUserId_createdAt_idx" ON "GroupOrder"("hostUserId", "createdAt");
CREATE UNIQUE INDEX "GroupItem_groupId_addedByUserId_dishId_key" ON "GroupItem"("groupId", "addedByUserId", "dishId");
CREATE INDEX "GroupItem_groupId_idx" ON "GroupItem"("groupId");
ALTER TABLE "GroupOrder" ADD CONSTRAINT "GroupOrder_hostUserId_fkey" FOREIGN KEY ("hostUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GroupOrder" ADD CONSTRAINT "GroupOrder_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "GroupItem" ADD CONSTRAINT "GroupItem_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "GroupOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GroupItem" ADD CONSTRAINT "GroupItem_addedByUserId_fkey" FOREIGN KEY ("addedByUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GroupItem" ADD CONSTRAINT "GroupItem_dishId_fkey" FOREIGN KEY ("dishId") REFERENCES "Dish"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
