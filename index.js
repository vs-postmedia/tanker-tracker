import 'dotenv/config';
import aisHub from './scripts/aishub.js';
import aisFriends from './scripts/aisfriends.js';
import aisStream from './scripts/aisstream.js';
import terminals from './data/static/terminals.js';



// VARS
const delay = 5;  // how long to wait between api calls (in min)
const runtime = 50; // how long websocket will stay open, in minutes
const ships_data_filepath = './data/ships-data';
const aisWs = 'wss://stream.aisstream.io/v0/stream'; // AISStream websocket


async function init() {
	console.log(`Node version: ${process.version}`);
	const aisApiKey = process.env.API_KEY_AISSTREAM;
	const aisHubApiKey = process.env.API_KEY_AISHUB;
	const aisFriendsApiKey = process.env.API_KEY_AISFRIENDS;

	if (!aisHubApiKey?.trim()) {
		throw new Error('API_KEY_AISHUB is missing. Set it to your AISHub API username (as a GitHub Actions secret when running the workflow).');
	}

	console.log(terminals)

	// aisfriends for kitimat
	await aisFriends.init(aisFriendsApiKey, terminals.filter(d => d.name === 'Kitimat')[0]);
	
	// aishub for burrard inlet
	const burrard = terminals.filter(d => d.name !== 'Kitimat');
	for (let i = 0; i < burrard.length; i++) {
		if (i > 0) {
			await new Promise(resolve => setTimeout(resolve, delay * 60 * 1000));
		}
		await aisHub.init(aisHubApiKey, burrard[i]);
	}
	

	// open stream
	await aisStream.init(aisWs, aisApiKey, runtime);

	console.log('Shutting down')
}

// kick isht off!!!
init().catch(error => {
	console.error('Error:', error.message);
	process.exitCode = 1;
});
