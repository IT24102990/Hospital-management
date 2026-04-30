export const isBlank = (value) => !String(value ?? '').trim();

export const isValidEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value ?? '').trim());

export const isStrongPassword = (value) => {
    const password = String(value ?? '');
    return (
        password.length >= 8
        && /[A-Z]/.test(password)
        && /[0-9]/.test(password)
        && /[!@#$%^&*(),.?":{}|<>]/.test(password)
    );
};

export const mapApiErrorsToFields = (error) => {
    const fieldErrors = {};
    const apiErrors = error?.response?.data?.errors;

    if (Array.isArray(apiErrors)) {
        apiErrors.forEach((entry) => {
            const key = entry?.path || entry?.param;
            if (key && !fieldErrors[key]) {
                fieldErrors[key] = entry.msg || 'Invalid value';
            }
        });
    }

    return fieldErrors;
};
