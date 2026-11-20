const { notarize } = require("@electron/notarize");

exports.default = async function notarizing(context) {
	const { electronPlatformName, appOutDir } = context;
	if (electronPlatformName !== "darwin") return;

	const appName = context.packager.appInfo.productFilename;

	return await notarize({
		appBundleId: "com.yourcompany.yourapp",
		appPath: `out.app`,
		appleId: process.env.APPLE_ID,
		appleIdPassword: process.env.APPLE_ID_PASSWORD, // app-specific password
		teamId: process.env.APPLE_TEAM_ID,
	});
};
