const status = document.querySelector('#docs-status');
const content = document.querySelector('#docs-content');

function endpointRow(path, method, operation) {
  const row = document.createElement('tr');
  for (const value of [method.toUpperCase(), path, operation.summary ?? operation.operationId ?? '']) {
    const cell = document.createElement('td');
    cell.textContent = value;
    row.append(cell);
  }
  return row;
}

async function loadDocumentation() {
  try {
    const response = await fetch('/openapi.json', { headers: { accept: 'application/json' } });
    if (!response.ok) throw new Error(`Could not load API documentation (${response.status})`);
    const apiDocument = await response.json();
    const table = window.document.createElement('table');
    const head = window.document.createElement('thead');
    const headerRow = window.document.createElement('tr');
    for (const label of ['Method', 'Path', 'Description']) {
      const cell = window.document.createElement('th');
      cell.scope = 'col';
      cell.textContent = label;
      headerRow.append(cell);
    }
    head.append(headerRow);
    table.append(head);
    const body = document.createElement('tbody');
    for (const [path, methods] of Object.entries(apiDocument.paths ?? {})) {
      for (const [method, operation] of Object.entries(methods)) {
        body.append(endpointRow(path, method, operation));
      }
    }
    table.append(body);
    content.replaceChildren(table);
    status.textContent = `${apiDocument.info?.title ?? 'API'} · OpenAPI ${apiDocument.openapi ?? ''}`;
  } catch (error) {
    status.textContent = error.message || 'API documentation could not be loaded.';
    status.classList.add('error-message');
  }
}

loadDocumentation();
