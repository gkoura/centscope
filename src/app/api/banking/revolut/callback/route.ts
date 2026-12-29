import { handleCallback } from "@/app/api/banking/response"

export async function GET(request: Request) {
    return handleCallback(request)
}
