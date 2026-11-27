import { z } from "zod";

const id = z.string().trim().min(1);
const gridCoordinate = z.number().int().min(0).max(240);

const tableNumber = z.string().trim().min(1).max(20);
const tableCapacity = z.number().int().min(1).max(50);
const tableStatus = z.enum(["AVAILABLE", "OCCUPIED", "RESERVED", "CLEANING"]);
const tableShape = z.enum(["square", "round", "rectangle"]);

export const createTableSchema = z.object({
  floorId: id,
  number: tableNumber,
  capacity: tableCapacity,
  status: tableStatus,
  shape: tableShape,
  posX: gridCoordinate,
  posY: gridCoordinate,
});

export const tablePositionSchema = z.object({
  id,
  posX: gridCoordinate,
  posY: gridCoordinate,
  shape: z.enum(["square", "round", "rectangle"]).optional(),
});

export const saveLayoutSchema = z.object({
  floorId: id,
  positions: z.array(tablePositionSchema).min(1).max(500),
});

export const updatePositionSchema = tablePositionSchema.omit({ id: true });

export const moveTableToFloorSchema = z.object({
  floorId: id,
});

export const mergeTablesSchema = z.object({
  tableIds: z.array(id).min(2).max(20).refine((ids) => new Set(ids).size === ids.length, "Table ids must be unique"),
  primaryTableId: id.optional(),
});

export const unmergeTablesSchema = z.object({
  groupId: id,
});

export type CreateTableInput = z.infer<typeof createTableSchema>;
export type TablePositionInput = z.infer<typeof tablePositionSchema>;
export type SaveLayoutInput = z.infer<typeof saveLayoutSchema>;
export type UpdatePositionInput = z.infer<typeof updatePositionSchema>;
export type MoveTableToFloorInput = z.infer<typeof moveTableToFloorSchema>;
export type MergeTablesInput = z.infer<typeof mergeTablesSchema>;
export type UnmergeTablesInput = z.infer<typeof unmergeTablesSchema>;
