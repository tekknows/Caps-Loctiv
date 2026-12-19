(function () {
  const modules = new Set([
    "Authentication", "Employee Management", "Device Management", "Device Assignment",
    "Device Registration", "Shift Schedule", "Schedule Templates", "Website Blocking",
    "Website Blocking Templates", "Website Verification", "Employee Requests",
    "Ticket Management", "System Settings", "Report Exports", "Dashboard",
    "Analytics", "Schedules", "Assign Employee", "Employees", "Devices",
    "Tickets", "Audit Trail", "Settings", "Laptops"
  ]);
  const actions = new Set([
    "CREATE", "UPDATE", "DELETE", "ASSIGN", "UNASSIGN", "APPROVE", "REJECT",
    "ACTIVATE", "DEACTIVATE", "LOGIN", "LOGOUT", "EXPORT", "REVOKE",
    "ARCHIVE", "UNARCHIVE", "BULK_DELETE", "RETENTION CLEANUP"
  ]);
  const demoRecordsKey = "loctiv-demo-audit-records";

  function isLocalDemo() {
    return !window.LOCTIV_SUPABASE.isConfigured()
      && sessionStorage.getItem("loctiv-demo-session") === "administrator";
  }

  function isExtensionAuditEntry(record) {
    const actorRole = String(record.actor_role || "").trim().toLowerCase();
    const action = String(record.action || "").trim().toLowerCase();
    return actorRole === "employee"
      || ["device.login_verified", "device.registration_submitted"].includes(action);
  }

  function readDemoRecords() {
    const stored = localStorage.getItem(demoRecordsKey);
    if (!stored) return [];
    let records;
    try {
      records = JSON.parse(stored);
    } catch (error) {
      throw new Error("Local demo audit records are invalid. Clear this browser's demo audit data and try again.");
    }
    if (!Array.isArray(records)) {
      throw new Error("Local demo audit records are invalid. Clear this browser's demo audit data and try again.");
    }
    return records;
  }

  function actionForDescription(description) {
    const match = /^(signed in|signed out|exported|created|added|updated|changed|deleted|removed|assigned|unassigned|approved|rejected|activated|deactivated|revoked)\b/i.exec(description);
    if (!match) return null;
    const actionByVerb = {
      "signed in": "LOGIN",
      "signed out": "LOGOUT",
      exported: "EXPORT",
      created: "CREATE",
      added: "CREATE",
      updated: "UPDATE",
      changed: "UPDATE",
      deleted: "DELETE",
      removed: "DELETE",
      assigned: "ASSIGN",
      unassigned: "UNASSIGN",
      approved: "APPROVE",
      rejected: "REJECT",
      activated: "ACTIVATE",
      deactivated: "DEACTIVATE",
      revoked: "REVOKE"
    };
    return actionByVerb[match[1].toLowerCase()] || null;
  }

  function recordAction(action, description, moduleName, details, status) {
    action = String(action || "").toUpperCase();
    if (!action || !actions.has(action)) {
      return Promise.reject(new Error("Unsupported audit event. Use a supported audit action."));
    }
    if (!String(description || "").trim()) {
      return Promise.reject(new Error("Audit event description is required."));
    }
    const oldValues = details && typeof details === "object"
      && Object.prototype.hasOwnProperty.call(details, "old_values") ? details.old_values : null;
    const newValues = details && typeof details === "object"
      && Object.prototype.hasOwnProperty.call(details, "new_values") ? details.new_values
        : details && typeof details === "object" ? details : null;
    const auditModule = action === "EXPORT" ? "Report Exports"
      : modules.has(moduleName) ? moduleName
        : "System Settings";
    const location = window.LOCTIV_GET_AUDIT_LOCATION?.(auditModule, details)
      || { module: "Audit Trail", tab: null };
    if (isLocalDemo()) {
      try {
        const profile = JSON.parse(localStorage.getItem("loctiv-profile") || "{}");
        const records = readDemoRecords();
        const record = {
          id: `DEMO-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          actor_profile_id: "demo-admin-001",
          actor_name: profile.name || "System Admin",
          actor_role: "administrator",
          action,
          module: location.module,
          location_tab: location.tab,
          record_id: details?.record_id || null,
          description: String(description).slice(0, 1000),
          old_values: oldValues,
          new_values: newValues,
          ip_address: null,
          status: status || "success",
          created_at: new Date().toISOString(),
          metadata: typeof details === "string" ? { remark: details.slice(0, 500) } : {}
        };
        localStorage.setItem(demoRecordsKey, JSON.stringify([record, ...records]));
        return Promise.resolve(record);
      } catch (error) {
        return Promise.reject(error);
      }
    }
    return window.LOCTIV_SUPABASE.rpc("record_admin_audit_event", {
      p_module: auditModule,
      p_tab: location.tab,
      p_action: action,
      p_description: String(description).slice(0, 1000),
      p_remark: typeof details === "string" ? details.slice(0, 500) : null,
      p_record_id: details?.record_id || null,
      p_old_values: oldValues,
      p_new_values: newValues,
      p_status: status || "success"
    });
  }

  function record(description, moduleName, details, status) {
    const action = actionForDescription(String(description));
    if (!action) {
      return Promise.reject(new Error("Unsupported audit event. Use a supported audit action."));
    }
    return recordAction(action, description, moduleName, details, status);
  }

  function recordDeleteFailure(moduleName, record, deletionType, failureReason, tab) {
    const recordId = String(record?.record_id || "");
    if (!recordId) return Promise.reject(new Error("A record ID is required to audit a failed deletion."));
    const recordName = String(record?.record_name || recordId);
    return recordAction(
      "DELETE",
      `Failed to delete ${recordName}`,
      moduleName,
      {
        record_id: recordId,
        tab,
        new_values: {
          deletion_type: deletionType || "permanent",
          operation_result: "failed",
          failure_reason: String(failureReason || "Deletion failed.")
        }
      },
      "failure"
    );
  }

  async function recordBulkDelete(moduleName, records, tab) {
    if (!Array.isArray(records) || records.length === 0) {
      throw new Error("A bulk delete audit event must include affected records.");
    }
    const affectedRecords = records.map((record) => {
      const recordId = String(record?.record_id || "");
      const result = record?.result === "success" ? "success" : record?.result === "failed" ? "failed" : "";
      if (!recordId || !result) {
        throw new Error("Each bulk delete result requires a record ID and success or failed result.");
      }
      return {
        record_id: recordId,
        record_name: String(record.record_name || recordId),
        result,
        deletion_type: record.deletion_type === "soft" ? "soft" : "permanent",
        ...(result === "failed" ? { failure_reason: String(record.failure_reason || "Deletion failed.") } : {})
      };
    });
    const successful = affectedRecords.filter((record) => record.result === "success").length;
    const failed = affectedRecords.length - successful;
    const status = failed === 0 ? "success" : successful === 0 ? "failure" : "partial";
    const details = {
      tab: tab || null,
      new_values: {
        bulk_operation: {
          total_selected: affectedRecords.length,
          successful_deletions: successful,
          failed_deletions: failed,
          affected_records: affectedRecords
        }
      }
    };
    const description = `Bulk delete in ${moduleName}: ${successful} of ${affectedRecords.length} records deleted; ${failed} failed`;

    if (isLocalDemo()) {
      return recordAction("BULK_DELETE", description, moduleName, details, status);
    }
    return window.LOCTIV_SUPABASE.rpc("record_admin_bulk_delete_event", {
      p_module: moduleName,
      p_tab: tab || null,
      p_records: affectedRecords
    });
  }

  function ensureDemoRetentionAuditSamples() {
    if (!isLocalDemo()) return;

    const categories = [
      {
        key: "tickets",
        label: "Tickets",
        module: "Tickets",
        tab: "Ticket Records",
        deleted: 2,
        failed: 0,
        status: "success",
        description: "The system automatically deleted 2 expired Tickets records based on the configured retention policy.",
        records: [
          { record_id: "DEMO-TICKET-1042", record_name: "Ticket #1042 - Browser access issue", employee_id: "DEMO-EMP-001", employee_name: "Alex Morgan", employee_number: "EMP-001", result: "success" },
          { record_id: "DEMO-TICKET-1043", record_name: "Ticket #1043 - Device sync question", employee_id: "DEMO-EMP-002", employee_name: "Jamie Lee", employee_number: "EMP-002", result: "success" }
        ]
      },
      {
        key: "assignment-history",
        label: "Assignment History",
        module: "Assign Employee",
        tab: "Assignment History",
        deleted: 2,
        failed: 1,
        status: "partial",
        description: "Retention cleanup for Assignment History deleted 2 records; 1 record in this category could not be deleted.",
        records: [
          { record_id: "DEMO-ASG-2101", record_name: "EMP-001 - LOCTIV-DEVICE-12", employee_id: "DEMO-EMP-001", employee_name: "Alex Morgan", employee_number: "EMP-001", device_id: "DEMO-DEVICE-012", device_name: "LOCTIV-DEVICE-12", result: "success" },
          { record_id: "DEMO-ASG-2102", record_name: "EMP-003 - LOCTIV-DEVICE-08", employee_id: "DEMO-EMP-003", employee_name: "Taylor Reed", employee_number: "EMP-003", device_id: "DEMO-DEVICE-008", device_name: "LOCTIV-DEVICE-08", result: "success" },
          { record_id: "DEMO-ASG-2103", record_name: "EMP-004 - LOCTIV-DEVICE-03", employee_id: "DEMO-EMP-004", employee_name: "Morgan Chen", employee_number: "EMP-004", device_id: "DEMO-DEVICE-003", device_name: "LOCTIV-DEVICE-03", result: "failed", failure_reason: "Related registration data could not be detached." }
        ]
      },
      {
        key: "device-registration-requests",
        label: "Device Registration Requests",
        module: "Assign Employee",
        tab: "Device Registration Requests",
        deleted: 0,
        failed: null,
        status: "failure",
        failureReason: "The automatic retention cleanup failed. Please review the system logs.",
        description: "The automatic retention cleanup failed for Device Registration Requests. Please review the system logs.",
        records: []
      },
      {
        key: "audit-records",
        label: "Audit Records",
        module: "Audit Trail",
        tab: "Audit Records",
        deleted: 3,
        failed: 0,
        status: "success",
        description: "The system automatically deleted 3 expired Audit Records based on the configured retention policy.",
        records: [
          { record_id: "DEMO-AUDIT-7001", record_name: "Employee profile updated", employee_id: "DEMO-EMP-001", employee_name: "Alex Morgan", module: "Employee Management", action: "UPDATE", result: "success" },
          { record_id: "DEMO-AUDIT-7002", record_name: "Device assignment terminated", employee_id: "DEMO-EMP-002", employee_name: "Jamie Lee", module: "Device Assignment", action: "REVOKE", result: "success" },
          { record_id: "DEMO-AUDIT-7003", record_name: "Support ticket resolved", employee_id: "DEMO-EMP-003", employee_name: "Taylor Reed", module: "Ticket Management", action: "UPDATE", result: "success" }
        ]
      }
    ];
    const records = readDemoRecords().filter((record) => {
      const isOldBulkSample = record.new_values?.bulk_operation?.demo_sample_key?.startsWith("bulk-delete-")
        || (record.action === "BULK_DELETE"
          && record.record_id == null
          && String(record.description || "").startsWith("Demo sample: Bulk delete in Devices"));
      const sampleKey = record.metadata?.demo_retention_sample_key;
      const isOldRetentionSample = ["retention-success", "retention-partial", "retention-failure"].includes(sampleKey);
      return !isOldBulkSample && !isOldRetentionSample;
    });
    const now = Date.now();
    categories.forEach((category, index) => {
      const sampleKey = `retention-category-${category.key}`;
      const sample = {
        id: `DEMO-${now - index * 60000}-${Math.random().toString(36).slice(2, 8)}`,
        actor_profile_id: null,
        actor_name: "System",
        actor_role: "system",
        action: "RETENTION CLEANUP",
        module: category.module,
        location_tab: category.tab,
        record_id: null,
        description: category.description,
        old_values: null,
        new_values: {
          retention_cleanup: {
            category: category.key,
            category_label: category.label,
            successful_deletions: category.deleted,
            failed_deletions: category.failed,
            affected_records: category.records,
            failure_reason: category.failureReason || null,
            operation_status: category.status
          }
        },
        ip_address: null,
        status: category.status,
        created_at: new Date(now - index * 3600000).toISOString(),
        metadata: {
          event_source: "system",
          operation_result: category.status,
          demo_retention_sample_key: sampleKey,
          retention_category: category.key,
          retention_category_label: category.label,
          successful_deletions: category.deleted,
          failed_deletions: category.failed
        }
      };
      const existingIndex = records.findIndex((record) =>
        record.metadata?.demo_retention_sample_key === sampleKey
      );
      if (existingIndex < 0) {
        records.unshift(sample);
      } else {
        const existing = records[existingIndex];
        records[existingIndex] = {
          ...existing,
          ...sample,
          id: existing.id,
          created_at: existing.created_at || sample.created_at
        };
      }
    });
    localStorage.setItem(demoRecordsKey, JSON.stringify(records));
  }

  async function searchRecords(parameters) {
    if (!isLocalDemo()) {
      return window.LOCTIV_SUPABASE.rpc("search_audit_logs", parameters);
    }
    const search = String(parameters.p_search || "").trim().toLowerCase();
    const filtered = readDemoRecords().filter((item) => {
      if (isExtensionAuditEntry(item)) return false;
      const location = window.LOCTIV_GET_AUDIT_LOCATION?.(item.module, item.new_values)
        || { module: item.module, tab: item.location_tab || null };
      const module = location.module;
      const tab = item.location_tab || location.tab;
      if (parameters.p_module && module !== parameters.p_module) return false;
      if (parameters.p_tab && tab !== parameters.p_tab) return false;
      if (parameters.p_action && item.action !== parameters.p_action) return false;
      if (parameters.p_role && item.actor_role !== parameters.p_role) return false;
      if (parameters.p_status && item.status !== parameters.p_status) return false;
      const recordDate = String(item.created_at || "").slice(0, 10);
      if (parameters.p_date_from && recordDate < parameters.p_date_from) return false;
      if (parameters.p_date_to && recordDate > parameters.p_date_to) return false;
      if (search && ![
        item.actor_name, item.actor_role, item.module, item.action,
        item.description, item.record_id, item.actor_profile_id
      ].some((value) => String(value || "").toLowerCase().includes(search))) return false;
      return true;
    });
    filtered.sort((a, b) => {
      const dateOrder = new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
      const idOrder = String(a.id).localeCompare(String(b.id));
      return parameters.p_sort === "oldest" ? dateOrder || idOrder : -(dateOrder || idOrder);
    });
    const normalized = filtered.map((item) => {
      const location = window.LOCTIV_GET_AUDIT_LOCATION?.(item.module, item.new_values)
        || { module: item.module, tab: item.location_tab || null };
      return {
        ...item,
        module: location.module,
        location_tab: item.location_tab || location.tab
      };
    });
    const offset = Math.max(0, Number(parameters.p_offset) || 0);
    const limit = Math.max(1, Number(parameters.p_limit) || 25);
    return {
      total: normalized.length,
      records: normalized.slice(offset, offset + limit)
    };
  }

  function csvCell(value) {
    let text = value == null ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);
    if (/^[\s]*[=+\-@]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  }

  function recordsCsv(records, columns) {
    return [
      columns.map(([, label]) => csvCell(label)).join(","),
      ...records.map((recordItem) => columns.map(([key]) => csvCell(recordItem[key])).join(","))
    ].join("\r\n");
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function downloadRecordsCsv(records, filename, columns) {
    if (!records.length) return false;
    const exportColumns = columns || [...new Set(records.flatMap((item) => Object.keys(item)))]
      .map((key) => [key, key]);
    const content = recordsCsv(records, exportColumns);
    downloadBlob(new Blob(["\uFEFF", content], { type: "text/csv;charset=utf-8" }), filename);
    return true;
  }

  function xmlEscape(value) {
    return String(value ?? "").replace(/[&<>"']/g, (character) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      "\"": "&quot;",
      "'": "&apos;"
    })[character]);
  }

  function columnName(index) {
    let name = "";
    while (index > 0) {
      const remainder = (index - 1) % 26;
      name = String.fromCharCode(65 + remainder) + name;
      index = Math.floor((index - 1) / 26);
    }
    return name;
  }

  const crcTable = (() => {
    const table = new Uint32Array(256);
    for (let index = 0; index < 256; index += 1) {
      let value = index;
      for (let bit = 0; bit < 8; bit += 1) {
        value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
      }
      table[index] = value >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let crc = 0xffffffff;
    bytes.forEach((byte) => {
      crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
    });
    return (crc ^ 0xffffffff) >>> 0;
  }

  function zipFiles(files) {
    const encoder = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    let localOffset = 0;

    files.forEach(([filename, contents]) => {
      const nameBytes = encoder.encode(filename);
      const dataBytes = encoder.encode(contents);
      const checksum = crc32(dataBytes);
      const localHeader = new Uint8Array(30 + nameBytes.length);
      const localView = new DataView(localHeader.buffer);
      localView.setUint32(0, 0x04034b50, true);
      localView.setUint16(4, 20, true);
      localView.setUint16(6, 0x0800, true);
      localView.setUint16(8, 0, true);
      localView.setUint32(14, checksum, true);
      localView.setUint32(18, dataBytes.length, true);
      localView.setUint32(22, dataBytes.length, true);
      localView.setUint16(26, nameBytes.length, true);
      localHeader.set(nameBytes, 30);
      localParts.push(localHeader, dataBytes);

      const centralHeader = new Uint8Array(46 + nameBytes.length);
      const centralView = new DataView(centralHeader.buffer);
      centralView.setUint32(0, 0x02014b50, true);
      centralView.setUint16(4, 20, true);
      centralView.setUint16(6, 20, true);
      centralView.setUint16(8, 0x0800, true);
      centralView.setUint16(10, 0, true);
      centralView.setUint32(16, checksum, true);
      centralView.setUint32(20, dataBytes.length, true);
      centralView.setUint32(24, dataBytes.length, true);
      centralView.setUint16(28, nameBytes.length, true);
      centralView.setUint32(42, localOffset, true);
      centralHeader.set(nameBytes, 46);
      centralParts.push(centralHeader);
      localOffset += localHeader.length + dataBytes.length;
    });

    const centralSize = centralParts.reduce((size, part) => size + part.length, 0);
    const end = new Uint8Array(22);
    const endView = new DataView(end.buffer);
    endView.setUint32(0, 0x06054b50, true);
    endView.setUint16(8, files.length, true);
    endView.setUint16(10, files.length, true);
    endView.setUint32(12, centralSize, true);
    endView.setUint32(16, localOffset, true);
    return new Blob([...localParts, ...centralParts, end], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    });
  }

  function downloadWorkbookXlsx(sheets, filename) {
    const workbookSheets = sheets.map((sheet) => ({
      ...sheet,
      records: Array.isArray(sheet.records) ? sheet.records : [],
      columns: sheet.columns || [...new Set((sheet.records || []).flatMap((item) => Object.keys(item)))]
        .map((key) => [key, key])
    }));
    if (!workbookSheets.some((sheet) => sheet.records.length)) return false;

    const usedNames = new Set();
    workbookSheets.forEach((sheet) => {
      const baseName = String(sheet.name || "Sheet")
        .replace(/[\\/?*:[\]]/g, "-")
        .replace(/^'+|'+$/g, "")
        .slice(0, 31) || "Sheet";
      let name = baseName;
      let suffix = 2;
      while (usedNames.has(name.toLowerCase())) {
        const ending = ` (${suffix})`;
        name = `${baseName.slice(0, 31 - ending.length)}${ending}`;
        suffix += 1;
      }
      usedNames.add(name.toLowerCase());
      sheet.name = name;
    });

    const files = [];
    const sheetOverrides = workbookSheets.map((_, index) =>
      `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    ).join("");
    const sheetEntries = workbookSheets.map((sheet, index) =>
      `<sheet name="${xmlEscape(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`
    ).join("");
    const relationshipEntries = workbookSheets.map((_, index) =>
      `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`
    ).join("");

    files.push(
      ["[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheetOverrides}</Types>`],
      ["_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ["xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheetEntries}</sheets></workbook>`],
      ["xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relationshipEntries}</Relationships>`]
    );

    workbookSheets.forEach((sheet, sheetIndex) => {
      const rows = [
        sheet.columns.map(([, label]) => label),
        ...sheet.records.map((item) => sheet.columns.map(([key]) =>
          item[key] == null ? "" : typeof item[key] === "object" ? JSON.stringify(item[key]) : String(item[key])
        ))
      ];
      const sheetRows = rows.map((row, rowIndex) => `
        <row r="${rowIndex + 1}">${row.map((value, columnIndex) => `
          <c r="${columnName(columnIndex + 1)}${rowIndex + 1}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(value)}</t></is></c>
        `).join("")}</row>
      `).join("");
      const lastColumn = columnName(Math.max(1, sheet.columns.length));
      files.push([
        `xl/worksheets/sheet${sheetIndex + 1}.xml`,
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRows}</sheetData><autoFilter ref="A1:${lastColumn}${rows.length}"/></worksheet>`
      ]);
    });

    downloadBlob(zipFiles(files), filename);
    return true;
  }

  function downloadRecordsXlsx(records, filename, columns) {
    if (!records.length) return false;
    const exportColumns = columns || [...new Set(records.flatMap((item) => Object.keys(item)))]
      .map((key) => [key, key]);
    return downloadWorkbookXlsx([{
      name: "Audit Trail",
      records,
      columns: exportColumns
    }], filename);
  }

  async function downloadCsv(moduleName) {
    const records = [];
    let offset = 0;
    let total = 0;
    do {
      const response = await searchRecords({
        p_module: modules.has(moduleName) ? moduleName : null,
        p_limit: 100,
        p_offset: offset,
        p_sort: "newest"
      });
      records.push(...(response.records || []));
      total = Number(response.total) || 0;
      offset += 100;
    } while (offset < total);
    if (!records.length) return false;
    const columns = [
      ["id", "Audit ID"],
      ["actor_profile_id", "User ID"],
      ["module", "Module"],
      ["action", "Action"],
      ["description", "Description"],
      ["created_at", "Timestamp"],
      ["status", "Status"]
    ];
    const moduleSlug = modules.has(moduleName)
      ? `-${moduleName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`
      : "";
    return downloadRecordsCsv(
      records.map((item) => ({ ...item, id: item.id, actor_profile_id: item.actor_profile_id })),
      `loctiv-audit-logs${moduleSlug}-${new Date().toISOString().slice(0, 10)}.csv`,
      columns
    );
  }

  window.LOCTIV_ACTIVITY_LOG = Object.freeze({
    record,
    recordAction,
    recordDeleteFailure,
    recordBulkDelete,
    ensureDemoRetentionAuditSamples,
    searchRecords,
    downloadCsv,
    downloadRecordsCsv,
    downloadRecordsXlsx,
    downloadWorkbookXlsx
  });
})();
