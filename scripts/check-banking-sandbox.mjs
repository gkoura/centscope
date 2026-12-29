import {
    checkBankingSandbox,
    BankingError,
} from "../src/lib/enable-banking/provider.ts"

try {
    const { bankCount, mockAvailable } = await checkBankingSandbox()
    console.log(
        "Enable Banking sandbox authenticated. Active application and callback verified."
    )
    console.log(
        `Greece, personal account information: ${bankCount} sandbox institutions.`
    )
    if (mockAvailable) {
        console.log("Mock ASPSP available.")
    } else {
        console.error(
            "Mock ASPSP missing from the sandbox directory. Check the Mock ASPSP configuration."
        )
        process.exitCode = 1
    }
} catch (error) {
    console.error(
        error instanceof BankingError
            ? error.message
            : "Unexpected sandbox check failure."
    )
    process.exitCode = 1
}
