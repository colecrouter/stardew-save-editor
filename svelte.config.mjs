// rsvelte can read literal options here but cannot follow the asynchronous
// Vite configuration. Kit 3 receives the same options through config/app.ts.
export default {
	compilerOptions: {
		experimental: { async: true },
	},
};
