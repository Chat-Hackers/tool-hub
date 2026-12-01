import { DuckDBConnection, DuckDBInstance } from "@duckdb/node-api";
import path from "node:path";

let connection: DuckDBConnection;
let instance: DuckDBInstance;

export async function startDuckDB() {
    const chatHackersDuckDBFileName = "chathackers_duckdb.db";

    const dataDir = process.env.DUCKDB_DATA_DIR ?? path.resolve(__dirname, "../..");
    const dbPath = path.join(dataDir, chatHackersDuckDBFileName);

    instance = await DuckDBInstance.create(dbPath);
    connection = await instance.connect();

    const tables = [
        {
            name: "ModuleActivations",
            creationCommand:
                "CREATE TABLE ModuleActivations (module_id VARCHAR, room_id VARCHAR, active BOOLEAN, created_by_user_id VARCHAR);",
        },
        {
            name: "ToolUseSettings",
            creationCommand:
                "CREATE TABLE ToolUseSettings (room_id VARCHAR, admin_only BOOLEAN);"
        },
        {
            name: "AdminTokens",
            creationCommand:
                "CREATE TABLE AdminTokens (room_id VARCHAR, admin_token VARCHAR);"
        }, {
            name: "OptOuts",
            creationCommand:
                "CREATE TABLE OptOuts (room_id VARCHAR, user_id VARCHAR);"
        }
    ]

    const existingTablesRows = await connection.run("SHOW TABLES;");
    const existingTables = await existingTablesRows.getRowObjects();

    tables.forEach(async (table) => {
        const tableExists = existingTables.filter((existingTable) => existingTable.name === table.name).length > 0;

        if (tableExists) {
            console.log(`${table.name} already exists`);
        } else {
            await connection.run(table.creationCommand);
            console.log(`${table.name} created`);
        }
    });
}

export async function getActiveModulesForRoomId(roomId: string) {
    const getActiveModules = `SELECT * FROM ModuleActivations WHERE room_id='${roomId}' AND active=true;`;
    const activeModuleRows = await connection.run(getActiveModules);
    const activeModules = await activeModuleRows.getRowObjects();
    return activeModules;
}

export async function insertActiveModule(moduleId, roomId, userId) {
    const insertActiveModule = `INSERT INTO ModuleActivations VALUES ('${moduleId}', '${roomId}', 'TRUE', '${userId}');`;
    await connection.run(insertActiveModule);
}

export async function updateModuleActivation(moduleId, roomId, active) {
    const updateModuleActivation = `UPDATE ModuleActivations SET active=${active ? 'TRUE' : 'FALSE'} WHERE module_id='${moduleId}' AND room_id='${roomId}';`;
    await connection.run(updateModuleActivation);
}

export async function insertToolUseSetting(roomId: string, adminOnly: boolean) {
    const insertToolUseSetting = `INSERT INTO ToolUseSettings (room_id, admin_only) VALUES ($1, $2);`;
    const prepared = await connection.prepare(insertToolUseSetting);
    prepared.bindVarchar(1, roomId);
    prepared.bindBoolean(2, adminOnly);
    await prepared.run();
}

export async function getToolUseSetting(roomId: string) {
    const selectToolUseSetting = `SELECT * FROM ToolUseSettings WHERE room_id=$1;`;
    const prepared = await connection.prepare(selectToolUseSetting);
    prepared.bindVarchar(1, roomId);
    const toolUseSettingsRows = await prepared.run();
    const toolUseSettings = await toolUseSettingsRows.getRowObjects();
    return toolUseSettings[0] as { room_id: string; admin_only: boolean } | undefined;
}

export async function deleteToolUseSettings(roomId: string) {
    const deleteToolUseSettings = `DELETE FROM ToolUseSettings WHERE room_id=$1;`;
    const prepared = await connection.prepare(deleteToolUseSettings);
    prepared.bindVarchar(1, roomId);
    await prepared.run();
}

export async function insertAdminToken(roomId: string, token: string) {
    const insertAdminToken = `INSERT INTO AdminTokens (room_id, admin_token) VALUES ($1, $2);`;
    const prepared = await connection.prepare(insertAdminToken);
    prepared.bindVarchar(1, roomId);
    prepared.bindVarchar(2, token);
    await prepared.run();
}

export async function getAdminTokens(roomId: string) {
    const selectAdminTokens = `SELECT * FROM AdminTokens WHERE room_id=$1;`;
    const prepared = await connection.prepare(selectAdminTokens);
    prepared.bindVarchar(1, roomId);
    const adminTokensRows = await prepared.run();
    const adminTokens = await adminTokensRows.getRowObjects();
    return adminTokens;
}

export async function getOptOut(roomId: string, userId: string) {
    const selectOptOut = `SELECT * FROM OptOuts WHERE room_id=$1 AND user_id=$2;`;
    const prepared = await connection.prepare(selectOptOut);
    prepared.bindVarchar(1, roomId);
    prepared.bindVarchar(2, userId);
    const optOutRows = await prepared.run();
    const optOuts = await optOutRows.getRowObjects();
    return optOuts[0];
}

export async function getOptOutsByRoomId(roomId: string) {
    const selectOptOuts = `SELECT * FROM OptOuts WHERE room_id=$1;`;
    const prepared = await connection.prepare(selectOptOuts);
    prepared.bindVarchar(1, roomId);
    const optOutRows = await prepared.run();
    const optOuts = await optOutRows.getRowObjects();
    return optOuts;
}

export async function getOptOuts() {
    const selectOptOuts = `SELECT * FROM OptOuts;`;
    const prepared = await connection.prepare(selectOptOuts);
    const optOutRows = await prepared.run();
    const optOuts = await optOutRows.getRowObjects();
    return optOuts;
}

export async function insertOptOut(roomId: string, userId: string) {
    const insertOptOut = `INSERT INTO OptOuts (room_id, user_id) VALUES ($1, $2);`;
    const prepared = await connection.prepare(insertOptOut);
    prepared.bindVarchar(1, roomId);
    prepared.bindVarchar(2, userId);
    await prepared.run();
}

export async function deleteOptOut(roomId: string, userId: string) {
    const deleteOptOut = `DELETE FROM OptOuts WHERE room_id=$1 AND user_id=$2;`;
    const prepared = await connection.prepare(deleteOptOut);
    prepared.bindVarchar(1, roomId);
    prepared.bindVarchar(2, userId);
    await prepared.run();
}

process.on("SIGINT", () => {
    connection.closeSync();       // disconnect the connection
    instance.closeSync();   // release the file lock
    process.exit(0);
});

process.on("SIGTERM", () => {
    connection.closeSync();
    instance.closeSync();
    process.exit(0);
});