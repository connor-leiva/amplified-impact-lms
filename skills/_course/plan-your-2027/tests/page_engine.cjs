// Runs the math that ships inside the plan page, outside a browser, so the tests can hold it to plan.py.
//   node page_engine.cjs <plan-template.html or a built page> <cases.json>
// cases.json is a list of {model, inputs}. Prints the list of results as JSON.
const fs = require('fs');
const page = fs.readFileSync(process.argv[2], 'utf8');
const a = page.indexOf('/*ENGINE-START*/'), b = page.indexOf('/*ENGINE-END*/');
if (a < 0 || b < 0) { console.error('The page has no engine markers.'); process.exit(2); }
const compute = new Function(page.slice(a, b) + '\nreturn compute;')();
const cases = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
process.stdout.write(JSON.stringify(cases.map((c) => compute(c.model, c.inputs))));
