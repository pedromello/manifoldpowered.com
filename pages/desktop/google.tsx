// Reuse the same identity verification, account creation and explicit OTP
// linking steps as the website. Only this route can initiate a native grant.
export { default } from "../login";
