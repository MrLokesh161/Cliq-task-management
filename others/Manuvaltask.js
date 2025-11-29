'use strict';

const express = require('express');
const catalyst = require('zcatalyst-sdk-node');

const app = express();

// GET /addtask (Cliq does NOT send body, so use query params)
app.get('/addtask', async (req, res) => {
  try {
    const catalystApp = catalyst.initialize(req);
    const zcql = catalystApp.zcql();

    const q = req.query;

    const assignee_id = q.assignee_id;
    const assignee_name = q.assignee_name || '';
    const task_name_raw = q.task_name;
    const created_by = q.created_by || '';

    if (!assignee_id || !task_name_raw) {
      return res.status(400).json({ error: 'assignee_id and task_name required' });
    }

    // escape single quotes
    const task_name = task_name_raw.replace(/'/g, "\\'");

    // Format datetime YYYY-MM-DD HH:MM:SS
    const now = new Date();
    const YYYY = now.getFullYear();
    const MM = String(now.getMonth() + 1).padStart(2, '0');
    const DD = String(now.getDate()).padStart(2, '0');
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');

    const created_at = `${YYYY}-${MM}-${DD} ${hh}:${mm}:${ss}`;

    const insertQuery = `
      INSERT INTO tasks
        (assignee_id, assignee_name, task_name, created_by, created_at, completed)
      VALUES
        ('${assignee_id}', '${assignee_name}', '${task_name}', '${created_by}', '${created_at}', false);
    `;

    await zcql.executeZCQLQuery(insertQuery);

    return res.json({ message: 'Task added' });

  } catch (err) {
    console.error("Error in /addtask:", err);
    return res.status(500).json({ error: 'Server error', details: err.message });
  }
});


// GET /fetchtask (query param version)
app.get('/fetchtask', async (req, res) => {
  try {
    const catalystApp = catalyst.initialize(req);
    const zcql = catalystApp.zcql();

    const assignee = req.query.assignee_id;
    if (!assignee) {
      return res.status(400).json({ error: 'assignee_id required' });
    }

    const selectQuery = `
      SELECT ROWID as id, assignee_id, assignee_name, task_name, created_by, created_at, completed
      FROM tasks
      WHERE assignee_id = '${assignee}'
      ORDER BY created_at DESC;
    `;

    const result = await zcql.executeZCQLQuery(selectQuery);
    const rows = result.data || [];

    return res.json({ tasks: rows });

  } catch (err) {
    console.error("Error in /fetchtask:", err);
    return res.status(500).json({ error: 'Server error', details: err.message });
  }
});



module.exports = app;
