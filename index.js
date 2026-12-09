import 'dotenv/config';
import aisFriends from './scripts/kitimat.js';
import aisStream from './scripts/aisstream.js';
import terminals from './data/static/terminals.js';



// VARS
const delay = 2 * 60 * 1000; // how long to wait between aisfriends api calls
const runtime = 50; // how long websocket will stay open, in minutes
const ships_data_filepath = './data/ships-data';
const aisWs = 'wss://stream.aisstream.io/v0/stream'; // AISStream websocket


async function init() {
	console.log(`Node version: ${process.version}`);
	const aisApiKey = process.env.API_KEY_AISSTREAM;
	const aisFriendsApiKey = process.env.API_KEY_AISFRIENDS;

	console.log(terminals)
	
	// search each terminal for ships
	for (let i = 0; i < terminals.length; i++) {
		if (i > 0) {
			await new Promise(resolve => setTimeout(resolve, delay));
		}
		await aisFriends.init(aisFriendsApiKey, terminals[i]);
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
