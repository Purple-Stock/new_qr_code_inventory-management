import { vi } from "vitest";
import {
  createTeamStockTransaction,
  deleteTeamTransaction,
} from "@/lib/services/stock-transactions";
import { ERROR_CODES } from "@/lib/errors";
import { getTestDb, cleanupTestDb, clearTestDb } from "../../helpers/test-db";
import {
  companies,
  companyRoles,
  items,
  locations,
  stockTransactions,
  teamMembers,
  teams,
  users,
} from "@/db/schema";
import { eq } from "drizzle-orm";

const { drizzle } = getTestDb();

const { notifyIfMinimumStockCrossedMock } = vi.hoisted(() => ({
  notifyIfMinimumStockCrossedMock: vi.fn(),
}));

vi.mock("@/lib/services/low-stock-alert", () => ({
  notifyIfMinimumStockCrossed: (...args: unknown[]) =>
    notifyIfMinimumStockCrossedMock(...args),
}));

vi.doMock("@/db/client", () => ({
  sqlite: drizzle,
}));

describe("stock-transactions service", () => {
  beforeEach(async () => {
    notifyIfMinimumStockCrossedMock.mockReset();
    notifyIfMinimumStockCrossedMock.mockResolvedValue(undefined);
    await clearTestDb();
  });

  afterAll(() => {
    cleanupTestDb();
  });

  it("creates a stock transaction when payload and permission are valid", async () => {
    const { drizzle } = getTestDb();
    const [user] = await drizzle
      .insert(users)
      .values({
        email: "stock-service@example.com",
        passwordHash: "hash",
        role: "admin",
      })
      .returning();
    const [team] = await drizzle
      .insert(teams)
      .values({ name: "Stock Team", userId: user.id, companyId: null })
      .returning();
    await drizzle.insert(teamMembers).values({
      teamId: team.id,
      userId: user.id,
      role: "admin",
      status: "active",
    });
    const [location] = await drizzle
      .insert(locations)
      .values({ name: "Main", description: null, teamId: team.id })
      .returning();
    const [item] = await drizzle
      .insert(items)
      .values({
        name: "Item 1",
        barcode: "stock-service-barcode",
        teamId: team.id,
        locationId: location.id,
        initialQuantity: 0,
        currentStock: 0,
      })
      .returning();

    const result = await createTeamStockTransaction({
      teamId: team.id,
      requestUserId: user.id,
      payload: {
        itemId: item.id,
        transactionType: "stock_in",
        quantity: 5,
        notes: "seed",
        locationId: location.id,
      },
    });

    expect(result.ok).toBe(true);
  });

  it("allows stock_out and rejects stock_in for a QR-out custom role", async () => {
    const { drizzle } = getTestDb();
    const [user] = await drizzle
      .insert(users)
      .values({
        email: "qr-out-custom@example.com",
        passwordHash: "hash",
        role: "operator",
      })
      .returning();
    const [company] = await drizzle
      .insert(companies)
      .values({ name: "QR Out Co", slug: "qr-out-co" })
      .returning();
    const [team] = await drizzle
      .insert(teams)
      .values({ name: "QR Out Team", userId: user.id, companyId: company.id })
      .returning();
    const [role] = await drizzle
      .insert(companyRoles)
      .values({
        companyId: company.id,
        name: "Baixa no QR",
        permissionsJson: JSON.stringify(["stock:out"]),
        qrOnly: true,
      })
      .returning();
    await drizzle.insert(teamMembers).values({
      teamId: team.id,
      userId: user.id,
      role: "custom",
      status: "active",
      customRoleId: role.id,
    });
    const [location] = await drizzle
      .insert(locations)
      .values({ name: "Yard", description: null, teamId: team.id })
      .returning();
    const [item] = await drizzle
      .insert(items)
      .values({
        name: "Pallet",
        barcode: "qr-out-pallet",
        teamId: team.id,
        locationId: location.id,
        initialQuantity: 5,
        currentStock: 5,
      })
      .returning();

    const outResult = await createTeamStockTransaction({
      teamId: team.id,
      requestUserId: user.id,
      payload: {
        itemId: item.id,
        transactionType: "stock_out",
        quantity: 1,
        locationId: location.id,
      },
    });
    expect(outResult.ok).toBe(true);

    const inResult = await createTeamStockTransaction({
      teamId: team.id,
      requestUserId: user.id,
      payload: {
        itemId: item.id,
        transactionType: "stock_in",
        quantity: 1,
        locationId: location.id,
      },
    });
    expect(inResult.ok).toBe(false);
    if (!inResult.ok) {
      expect(inResult.error.status).toBe(403);
      expect(inResult.error.errorCode).toBe(ERROR_CODES.INSUFFICIENT_PERMISSIONS);
    }
  });

  it("returns 400 for invalid payload", async () => {
    const { drizzle } = getTestDb();
    const [user] = await drizzle
      .insert(users)
      .values({
        email: "stock-invalid@example.com",
        passwordHash: "hash",
        role: "admin",
      })
      .returning();
    const [team] = await drizzle
      .insert(teams)
      .values({ name: "Stock Team 2", userId: user.id, companyId: null })
      .returning();
    await drizzle.insert(teamMembers).values({
      teamId: team.id,
      userId: user.id,
      role: "admin",
      status: "active",
    });

    const result = await createTeamStockTransaction({
      teamId: team.id,
      requestUserId: user.id,
      payload: {
        itemId: "bad",
      },
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.status).toBe(400);
    expect(result.error.errorCode).toBe(ERROR_CODES.VALIDATION_ERROR);
  });

  it("deletes a transaction with valid permission and team scope", async () => {
    const { drizzle } = getTestDb();
    const [user] = await drizzle
      .insert(users)
      .values({
        email: "stock-delete@example.com",
        passwordHash: "hash",
        role: "admin",
      })
      .returning();
    const [team] = await drizzle
      .insert(teams)
      .values({ name: "Stock Delete Team", userId: user.id, companyId: null })
      .returning();
    await drizzle.insert(teamMembers).values({
      teamId: team.id,
      userId: user.id,
      role: "admin",
      status: "active",
    });
    const [location] = await drizzle
      .insert(locations)
      .values({ name: "Delete Main", description: null, teamId: team.id })
      .returning();
    const [item] = await drizzle
      .insert(items)
      .values({
        name: "Item Delete",
        barcode: "stock-delete-barcode",
        teamId: team.id,
        locationId: location.id,
        initialQuantity: 0,
        currentStock: 10,
      })
      .returning();
    const [transaction] = await drizzle
      .insert(stockTransactions)
      .values({
        itemId: item.id,
        teamId: team.id,
        transactionType: "stock_out",
        quantity: 2,
        userId: user.id,
      })
      .returning();

    const result = await deleteTeamTransaction({
      teamId: team.id,
      transactionId: transaction.id,
      requestUserId: user.id,
    });

    expect(result.ok).toBe(true);
  });

  it("allows an operator to delete a transaction within the same team", async () => {
    const { drizzle } = getTestDb();
    const [owner] = await drizzle
      .insert(users)
      .values({
        email: "stock-owner@example.com",
        passwordHash: "hash",
        role: "admin",
      })
      .returning();
    const [operator] = await drizzle
      .insert(users)
      .values({
        email: "stock-operator@example.com",
        passwordHash: "hash",
        role: "operator",
      })
      .returning();
    const [team] = await drizzle
      .insert(teams)
      .values({
        name: "Stock Operator Team",
        userId: owner.id,
        companyId: null,
      })
      .returning();
    await drizzle.insert(teamMembers).values([
      {
        teamId: team.id,
        userId: owner.id,
        role: "admin",
        status: "active",
      },
      {
        teamId: team.id,
        userId: operator.id,
        role: "operator",
        status: "active",
      },
    ]);
    const [location] = await drizzle
      .insert(locations)
      .values({ name: "Operator Main", description: null, teamId: team.id })
      .returning();
    const [item] = await drizzle
      .insert(items)
      .values({
        name: "Item Operator Delete",
        barcode: "stock-operator-delete",
        teamId: team.id,
        locationId: location.id,
        initialQuantity: 0,
        currentStock: 5,
      })
      .returning();
    const [transaction] = await drizzle
      .insert(stockTransactions)
      .values({
        itemId: item.id,
        teamId: team.id,
        transactionType: "stock_out",
        quantity: 1,
        userId: owner.id,
      })
      .returning();

    const result = await deleteTeamTransaction({
      teamId: team.id,
      transactionId: transaction.id,
      requestUserId: operator.id,
    });

    expect(result.ok).toBe(true);
  });

  it("restores item stock after deleting a stock out transaction", async () => {
    const { drizzle } = getTestDb();
    const [user] = await drizzle
      .insert(users)
      .values({
        email: "stock-restore@example.com",
        passwordHash: "hash",
        role: "admin",
      })
      .returning();
    const [team] = await drizzle
      .insert(teams)
      .values({ name: "Stock Restore Team", userId: user.id, companyId: null })
      .returning();
    await drizzle.insert(teamMembers).values({
      teamId: team.id,
      userId: user.id,
      role: "admin",
      status: "active",
    });
    const [location] = await drizzle
      .insert(locations)
      .values({ name: "Restore Main", description: null, teamId: team.id })
      .returning();
    const [item] = await drizzle
      .insert(items)
      .values({
        name: "Item Restore",
        barcode: "stock-restore-barcode",
        teamId: team.id,
        locationId: location.id,
        initialQuantity: 10,
        currentStock: 10,
      })
      .returning();

    const createResult = await createTeamStockTransaction({
      teamId: team.id,
      requestUserId: user.id,
      payload: {
        itemId: item.id,
        transactionType: "stock_out",
        quantity: 2,
        notes: "remove 2",
      },
    });

    expect(createResult.ok).toBe(true);
    if (!createResult.ok) return;

    const [afterCreate] = await drizzle
      .select()
      .from(items)
      .where(eq(items.id, item.id))
      .limit(1);

    expect(afterCreate.currentStock).toBe(8);

    const deleteResult = await deleteTeamTransaction({
      teamId: team.id,
      transactionId: createResult.data.transaction.id,
      requestUserId: user.id,
    });

    expect(deleteResult.ok).toBe(true);

    const [afterDelete] = await drizzle
      .select()
      .from(items)
      .where(eq(items.id, item.id))
      .limit(1);

    expect(afterDelete.currentStock).toBe(10);
  });

  it("restores adjusted stock after deleting a later stock out transaction", async () => {
    const { drizzle } = getTestDb();
    const [user] = await drizzle
      .insert(users)
      .values({
        email: "stock-adjust-restore@example.com",
        passwordHash: "hash",
        role: "admin",
      })
      .returning();
    const [team] = await drizzle
      .insert(teams)
      .values({
        name: "Stock Adjust Restore Team",
        userId: user.id,
        companyId: null,
      })
      .returning();
    await drizzle.insert(teamMembers).values({
      teamId: team.id,
      userId: user.id,
      role: "admin",
      status: "active",
    });
    const [location] = await drizzle
      .insert(locations)
      .values({
        name: "Adjust Restore Main",
        description: null,
        teamId: team.id,
      })
      .returning();
    const [item] = await drizzle
      .insert(items)
      .values({
        name: "Item Adjust Restore",
        barcode: "stock-adjust-restore",
        teamId: team.id,
        locationId: location.id,
        initialQuantity: 4,
        currentStock: 4,
      })
      .returning();

    const adjustResult = await createTeamStockTransaction({
      teamId: team.id,
      requestUserId: user.id,
      payload: {
        itemId: item.id,
        transactionType: "adjust",
        quantity: 10,
        notes: "adjust to 10",
        locationId: location.id,
      },
    });

    expect(adjustResult.ok).toBe(true);
    if (!adjustResult.ok) return;

    const stockOutResult = await createTeamStockTransaction({
      teamId: team.id,
      requestUserId: user.id,
      payload: {
        itemId: item.id,
        transactionType: "stock_out",
        quantity: 2,
        notes: "remove 2",
      },
    });

    expect(stockOutResult.ok).toBe(true);
    if (!stockOutResult.ok) return;

    const [afterStockOut] = await drizzle
      .select()
      .from(items)
      .where(eq(items.id, item.id))
      .limit(1);

    expect(afterStockOut.currentStock).toBe(8);

    const deleteResult = await deleteTeamTransaction({
      teamId: team.id,
      transactionId: stockOutResult.data.transaction.id,
      requestUserId: user.id,
    });

    expect(deleteResult.ok).toBe(true);

    const [afterDelete] = await drizzle
      .select()
      .from(items)
      .where(eq(items.id, item.id))
      .limit(1);

    expect(afterDelete.currentStock).toBe(10);
  });

  it("restores both teams stock when deleting an inter-team transfer transaction", async () => {
    const { drizzle } = getTestDb();
    const [user] = await drizzle
      .insert(users)
      .values({
        email: "transfer-delete@example.com",
        passwordHash: "hash",
        role: "admin",
      })
      .returning();
    const [company] = await drizzle
      .insert(companies)
      .values({ name: "Delete Transfer Co", slug: "delete-transfer-co" })
      .returning();
    const [sourceTeam] = await drizzle
      .insert(teams)
      .values({ name: "Source Delete", userId: user.id, companyId: company.id })
      .returning();
    const [destinationTeam] = await drizzle
      .insert(teams)
      .values({
        name: "Destination Delete",
        userId: user.id,
        companyId: company.id,
      })
      .returning();
    await drizzle.insert(teamMembers).values([
      {
        teamId: sourceTeam.id,
        userId: user.id,
        role: "admin",
        status: "active",
      },
      {
        teamId: destinationTeam.id,
        userId: user.id,
        role: "admin",
        status: "active",
      },
    ]);
    const [sourceLocation] = await drizzle
      .insert(locations)
      .values({ name: "Source Main", description: null, teamId: sourceTeam.id })
      .returning();
    const [destinationLocation] = await drizzle
      .insert(locations)
      .values({
        name: "Default Location",
        description: null,
        teamId: destinationTeam.id,
      })
      .returning();
    const [sourceItem] = await drizzle
      .insert(items)
      .values({
        name: "Transfer Delete Item",
        barcode: "transfer-delete-item",
        sku: "TDI-001",
        teamId: sourceTeam.id,
        locationId: sourceLocation.id,
        initialQuantity: 10,
        currentStock: 10,
      })
      .returning();

    const createResult = await createTeamStockTransaction({
      teamId: sourceTeam.id,
      requestUserId: user.id,
      payload: {
        itemId: sourceItem.id,
        transactionType: "move",
        quantity: 3,
        sourceLocationId: sourceLocation.id,
        destinationKind: "team",
        destinationTeamId: destinationTeam.id,
        notes: "transfer 3",
      },
    });

    expect(createResult.ok).toBe(true);
    if (!createResult.ok) return;

    const [sourceItemAfterCreate] = await drizzle
      .select()
      .from(items)
      .where(eq(items.id, sourceItem.id))
      .limit(1);
    const [destinationItemAfterCreate] = await drizzle
      .select()
      .from(items)
      .where(eq(items.teamId, destinationTeam.id))
      .limit(1);

    expect(sourceItemAfterCreate.currentStock).toBe(7);
    expect(destinationItemAfterCreate.currentStock).toBe(3);
    expect(destinationItemAfterCreate.locationId).toBe(destinationLocation.id);

    const deleteResult = await deleteTeamTransaction({
      teamId: sourceTeam.id,
      transactionId: createResult.data.transaction.id,
      requestUserId: user.id,
    });

    expect(deleteResult.ok).toBe(true);

    const [sourceItemAfterDelete] = await drizzle
      .select()
      .from(items)
      .where(eq(items.id, sourceItem.id))
      .limit(1);
    const destinationItemsAfterDelete = await drizzle
      .select()
      .from(items)
      .where(eq(items.teamId, destinationTeam.id));
    const destinationTransactionsAfterDelete = await drizzle
      .select()
      .from(stockTransactions)
      .where(eq(stockTransactions.teamId, destinationTeam.id));

    expect(sourceItemAfterDelete.currentStock).toBe(10);
    expect(destinationTransactionsAfterDelete).toHaveLength(0);
    expect(destinationItemsAfterDelete[0]?.currentStock ?? 0).toBe(0);
  });

  it("creates linked transactions when transferring between teams from same company", async () => {
    const { drizzle } = getTestDb();
    const [user] = await drizzle
      .insert(users)
      .values({
        email: "transfer-success@example.com",
        passwordHash: "hash",
        role: "admin",
      })
      .returning();
    const [company] = await drizzle
      .insert(companies)
      .values({ name: "Acme Group", slug: "acme-group" })
      .returning();
    const [sourceTeam] = await drizzle
      .insert(teams)
      .values({ name: "Direct", userId: user.id, companyId: company.id })
      .returning();
    const [destinationTeam] = await drizzle
      .insert(teams)
      .values({ name: "DPS", userId: user.id, companyId: company.id })
      .returning();
    await drizzle.insert(teamMembers).values([
      {
        teamId: sourceTeam.id,
        userId: user.id,
        role: "admin",
        status: "active",
      },
      {
        teamId: destinationTeam.id,
        userId: user.id,
        role: "admin",
        status: "active",
      },
    ]);
    const [sourceLocation] = await drizzle
      .insert(locations)
      .values({ name: "Direct Main", description: null, teamId: sourceTeam.id })
      .returning();
    await drizzle
      .insert(locations)
      .values({
        name: "DPS Main",
        description: null,
        teamId: destinationTeam.id,
      })
      .returning();
    const [sourceItem] = await drizzle
      .insert(items)
      .values({
        name: "Printer X",
        barcode: "printer-x-001",
        sku: "PX-001",
        teamId: sourceTeam.id,
        locationId: sourceLocation.id,
        initialQuantity: 10,
        currentStock: 10,
      })
      .returning();

    const result = await createTeamStockTransaction({
      teamId: sourceTeam.id,
      requestUserId: user.id,
      payload: {
        itemId: sourceItem.id,
        transactionType: "move",
        quantity: 3,
        sourceLocationId: sourceLocation.id,
        destinationKind: "team",
        destinationTeamId: destinationTeam.id,
        notes: "Transferência para DPS",
      },
    });

    expect(result.ok).toBe(true);

    const sourceTx = await drizzle
      .select()
      .from(stockTransactions)
      .where(eq(stockTransactions.teamId, sourceTeam.id));
    const destinationTx = await drizzle
      .select()
      .from(stockTransactions)
      .where(eq(stockTransactions.teamId, destinationTeam.id));

    expect(sourceTx).toHaveLength(1);
    expect(destinationTx).toHaveLength(1);
    expect(sourceTx[0].transactionType).toBe("stock_out");
    expect(destinationTx[0].transactionType).toBe("stock_in");
    expect(sourceTx[0].linkedTransactionId).toBe(destinationTx[0].id);
    expect(destinationTx[0].linkedTransactionId).toBe(sourceTx[0].id);
    expect(sourceTx[0].transferGroupId).toBeTruthy();
    expect(sourceTx[0].transferGroupId).toBe(destinationTx[0].transferGroupId);
  });

  it("reuses provided transferGroupId across inter-team batch operations", async () => {
    const { drizzle } = getTestDb();
    const [user] = await drizzle
      .insert(users)
      .values({
        email: "transfer-batch@example.com",
        passwordHash: "hash",
        role: "admin",
      })
      .returning();
    const [company] = await drizzle
      .insert(companies)
      .values({ name: "Batch Group Co", slug: "batch-group-co" })
      .returning();
    const [sourceTeam] = await drizzle
      .insert(teams)
      .values({ name: "Direct", userId: user.id, companyId: company.id })
      .returning();
    const [destinationTeam] = await drizzle
      .insert(teams)
      .values({ name: "DPS", userId: user.id, companyId: company.id })
      .returning();
    await drizzle.insert(teamMembers).values([
      {
        teamId: sourceTeam.id,
        userId: user.id,
        role: "admin",
        status: "active",
      },
      {
        teamId: destinationTeam.id,
        userId: user.id,
        role: "admin",
        status: "active",
      },
    ]);
    const [sourceLocation] = await drizzle
      .insert(locations)
      .values({ name: "Direct Main", description: null, teamId: sourceTeam.id })
      .returning();
    await drizzle
      .insert(locations)
      .values({
        name: "DPS Main",
        description: null,
        teamId: destinationTeam.id,
      })
      .returning();
    const [sourceItemA] = await drizzle
      .insert(items)
      .values({
        name: "Printer A",
        barcode: "printer-a-001",
        teamId: sourceTeam.id,
        locationId: sourceLocation.id,
        initialQuantity: 10,
        currentStock: 10,
      })
      .returning();
    const [sourceItemB] = await drizzle
      .insert(items)
      .values({
        name: "Printer B",
        barcode: "printer-b-001",
        teamId: sourceTeam.id,
        locationId: sourceLocation.id,
        initialQuantity: 8,
        currentStock: 8,
      })
      .returning();

    const batchId = "batch-transfer-20260305";
    for (const sourceItem of [sourceItemA, sourceItemB]) {
      const result = await createTeamStockTransaction({
        teamId: sourceTeam.id,
        requestUserId: user.id,
        payload: {
          itemId: sourceItem.id,
          transactionType: "move",
          quantity: 1,
          sourceLocationId: sourceLocation.id,
          destinationKind: "team",
          destinationTeamId: destinationTeam.id,
          transferGroupId: batchId,
        },
      });
      expect(result.ok).toBe(true);
    }

    const sourceTx = await drizzle
      .select()
      .from(stockTransactions)
      .where(eq(stockTransactions.teamId, sourceTeam.id));

    expect(sourceTx).toHaveLength(2);
    expect(sourceTx.every((tx) => tx.transferGroupId === batchId)).toBe(true);
  });

  it("blocks transfer between teams from different companies", async () => {
    const { drizzle } = getTestDb();
    const [user] = await drizzle
      .insert(users)
      .values({
        email: "transfer-company@example.com",
        passwordHash: "hash",
        role: "admin",
      })
      .returning();
    const [companyA] = await drizzle
      .insert(companies)
      .values({ name: "Company A", slug: "company-a" })
      .returning();
    const [companyB] = await drizzle
      .insert(companies)
      .values({ name: "Company B", slug: "company-b" })
      .returning();
    const [sourceTeam] = await drizzle
      .insert(teams)
      .values({ name: "Source", userId: user.id, companyId: companyA.id })
      .returning();
    const [destinationTeam] = await drizzle
      .insert(teams)
      .values({ name: "Destination", userId: user.id, companyId: companyB.id })
      .returning();
    await drizzle.insert(teamMembers).values([
      {
        teamId: sourceTeam.id,
        userId: user.id,
        role: "admin",
        status: "active",
      },
      {
        teamId: destinationTeam.id,
        userId: user.id,
        role: "admin",
        status: "active",
      },
    ]);
    const [sourceLocation] = await drizzle
      .insert(locations)
      .values({ name: "Source Main", description: null, teamId: sourceTeam.id })
      .returning();
    const [sourceItem] = await drizzle
      .insert(items)
      .values({
        name: "Machine",
        barcode: "machine-company-check",
        teamId: sourceTeam.id,
        locationId: sourceLocation.id,
        initialQuantity: 5,
        currentStock: 5,
      })
      .returning();

    const result = await createTeamStockTransaction({
      teamId: sourceTeam.id,
      requestUserId: user.id,
      payload: {
        itemId: sourceItem.id,
        transactionType: "move",
        quantity: 2,
        sourceLocationId: sourceLocation.id,
        destinationKind: "team",
        destinationTeamId: destinationTeam.id,
      },
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.status).toBe(400);
    expect(result.error.errorCode).toBe(ERROR_CODES.VALIDATION_ERROR);
  });

  it("blocks transfer when user is not member of destination team", async () => {
    const { drizzle } = getTestDb();
    const [user] = await drizzle
      .insert(users)
      .values({
        email: "transfer-membership@example.com",
        passwordHash: "hash",
        role: "admin",
      })
      .returning();
    const [company] = await drizzle
      .insert(companies)
      .values({ name: "Membership Co", slug: "membership-co" })
      .returning();
    const [sourceTeam] = await drizzle
      .insert(teams)
      .values({ name: "Source Team", userId: user.id, companyId: company.id })
      .returning();
    const [destinationTeam] = await drizzle
      .insert(teams)
      .values({
        name: "Restricted Team",
        userId: user.id,
        companyId: company.id,
      })
      .returning();
    await drizzle.insert(teamMembers).values({
      teamId: sourceTeam.id,
      userId: user.id,
      role: "admin",
      status: "active",
    });
    const [sourceLocation] = await drizzle
      .insert(locations)
      .values({ name: "Source", description: null, teamId: sourceTeam.id })
      .returning();
    const [sourceItem] = await drizzle
      .insert(items)
      .values({
        name: "Machine Z",
        barcode: "machine-z-001",
        teamId: sourceTeam.id,
        locationId: sourceLocation.id,
        initialQuantity: 9,
        currentStock: 9,
      })
      .returning();

    const result = await createTeamStockTransaction({
      teamId: sourceTeam.id,
      requestUserId: user.id,
      payload: {
        itemId: sourceItem.id,
        transactionType: "move",
        quantity: 1,
        sourceLocationId: sourceLocation.id,
        destinationKind: "team",
        destinationTeamId: destinationTeam.id,
      },
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.status).toBe(403);
  });

  it("returns 409 when moving an item that is not at the claimed source location", async () => {
    const { drizzle } = getTestDb();
    const [user] = await drizzle
      .insert(users)
      .values({
        email: "grauna-service-move@example.com",
        passwordHash: "hash",
        role: "admin",
      })
      .returning();
    const [team] = await drizzle
      .insert(teams)
      .values({ name: "Audiovisual", userId: user.id, companyId: null })
      .returning();
    await drizzle.insert(teamMembers).values({
      teamId: team.id,
      userId: user.id,
      role: "admin",
      status: "active",
    });
    const [grauna] = await drizzle
      .insert(locations)
      .values({ name: "Graúna", description: null, teamId: team.id })
      .returning();
    const [ariel] = await drizzle
      .insert(locations)
      .values({ name: "Ariel", description: null, teamId: team.id })
      .returning();
    const [junior] = await drizzle
      .insert(locations)
      .values({ name: "Júnior", description: null, teamId: team.id })
      .returning();
    const [camera] = await drizzle
      .insert(items)
      .values({
        name: "SONY ZVE-10 B",
        barcode: "6584599408468",
        teamId: team.id,
        locationId: ariel.id,
        initialQuantity: 1,
        currentStock: 1,
      })
      .returning();

    const result = await createTeamStockTransaction({
      teamId: team.id,
      requestUserId: user.id,
      payload: {
        itemId: camera.id,
        transactionType: "move",
        quantity: 1,
        sourceLocationId: grauna.id,
        destinationLocationId: junior.id,
        destinationKind: "location",
      },
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.status).toBe(409);
    expect(result.error.errorCode).toBe(
      ERROR_CODES.ITEM_NOT_AT_SOURCE_LOCATION
    );
    expect(result.error.error).toMatch(/SONY ZVE-10 B/);
    expect(result.error.error).toMatch(/Graúna/);
    expect(result.error.error).toMatch(/Ariel/);

    const [freshCamera] = await drizzle
      .select()
      .from(items)
      .where(eq(items.id, camera.id))
      .limit(1);
    expect(freshCamera.locationId).toBe(ariel.id);
  });

  it("allows stocking in at a second location and sums catalog stock", async () => {
    const { drizzle } = getTestDb();
    const [user] = await drizzle
      .insert(users)
      .values({
        email: "stock-in-teleport@example.com",
        passwordHash: "hash",
        role: "admin",
      })
      .returning();
    const [team] = await drizzle
      .insert(teams)
      .values({ name: "Audiovisual In", userId: user.id, companyId: null })
      .returning();
    await drizzle.insert(teamMembers).values({
      teamId: team.id,
      userId: user.id,
      role: "admin",
      status: "active",
    });
    const [locationA] = await drizzle
      .insert(locations)
      .values({ name: "A", description: null, teamId: team.id })
      .returning();
    const [locationB] = await drizzle
      .insert(locations)
      .values({ name: "B", description: null, teamId: team.id })
      .returning();
    const [cable] = await drizzle
      .insert(items)
      .values({
        name: "XLR Cable",
        barcode: "xlr-service-teleport",
        teamId: team.id,
        locationId: locationB.id,
        initialQuantity: 7,
        currentStock: 7,
      })
      .returning();

    const result = await createTeamStockTransaction({
      teamId: team.id,
      requestUserId: user.id,
      payload: {
        itemId: cable.id,
        transactionType: "stock_in",
        quantity: 3,
        locationId: locationA.id,
      },
    });

    expect(result.ok).toBe(true);
    const [freshCable] = await drizzle
      .select()
      .from(items)
      .where(eq(items.id, cable.id))
      .limit(1);
    expect(freshCable.currentStock).toBe(10);
  });

  it("returns 409 when stocking in would exceed the item maximum quantity", async () => {
    const { drizzle } = getTestDb();
    const [user] = await drizzle
      .insert(users)
      .values({
        email: "max-stock-service@example.com",
        passwordHash: "hash",
        role: "admin",
      })
      .returning();
    const [team] = await drizzle
      .insert(teams)
      .values({ name: "Unique Service", userId: user.id, companyId: null })
      .returning();
    await drizzle.insert(teamMembers).values({
      teamId: team.id,
      userId: user.id,
      role: "admin",
      status: "active",
    });
    const [grauna] = await drizzle
      .insert(locations)
      .values({ name: "Graúna", description: null, teamId: team.id })
      .returning();
    const [camera] = await drizzle
      .insert(items)
      .values({
        name: "SONY ZVE-10 B",
        barcode: "unique-sony-service",
        teamId: team.id,
        locationId: grauna.id,
        initialQuantity: 1,
        currentStock: 1,
        maximumStock: 1,
      })
      .returning();

    const result = await createTeamStockTransaction({
      teamId: team.id,
      requestUserId: user.id,
      payload: {
        itemId: camera.id,
        transactionType: "stock_in",
        quantity: 1,
        locationId: grauna.id,
      },
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.status).toBe(409);
    expect(result.error.errorCode).toBe(
      ERROR_CODES.ITEM_MAXIMUM_STOCK_EXCEEDED
    );
    expect(result.error.error).toMatch(/SONY ZVE-10 B/);
    expect(result.error.error).toMatch(/1/);
  });

  it("notifies after a stock-out that crosses the item minimum", async () => {
    const { drizzle } = getTestDb();
    const [user] = await drizzle
      .insert(users)
      .values({
        email: "min-stock-out@example.com",
        passwordHash: "hash",
        role: "admin",
      })
      .returning();
    const [team] = await drizzle
      .insert(teams)
      .values({ name: "Min Stock Team", userId: user.id, companyId: null })
      .returning();
    await drizzle.insert(teamMembers).values({
      teamId: team.id,
      userId: user.id,
      role: "admin",
      status: "active",
    });
    const [location] = await drizzle
      .insert(locations)
      .values({ name: "Main", description: null, teamId: team.id })
      .returning();
    const [item] = await drizzle
      .insert(items)
      .values({
        name: "Cabo HDMI",
        sku: "HDMI-1",
        barcode: "min-stock-out-barcode",
        teamId: team.id,
        locationId: location.id,
        initialQuantity: 5,
        currentStock: 5,
        minimumStock: 2,
      })
      .returning();

    const result = await createTeamStockTransaction({
      teamId: team.id,
      requestUserId: user.id,
      payload: {
        itemId: item.id,
        transactionType: "stock_out",
        quantity: 4,
        locationId: location.id,
      },
    });

    expect(result.ok).toBe(true);
    expect(notifyIfMinimumStockCrossedMock).toHaveBeenCalledWith(
      expect.objectContaining({
        teamId: team.id,
        itemName: "Cabo HDMI",
        itemSku: "HDMI-1",
        previousStock: 5,
        nextStock: 1,
        minimumStock: 2,
      })
    );
  });
});
