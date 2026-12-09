| Model | Window | Moments kept | Pairs | Same job | Predictor | Expected | 95% range if every agent chose alone | Real count is | AUC (95% interval) | Log-lik. inside minus it (95% interval) |
|---|---|---|---|---|---|---|---|---|---|---|
| gpt-oss (guard on) | 10 s | 169 | 88 | 22 | inside | 14.1 | 8 to 21 | **above** | 0.61 (0.38 to 0.76) | - |
| gpt-oss (guard on) | 10 s | 169 | 88 | 22 | layout | 16.7 | 10 to 24 | **in range** | 0.53 (0.35 to 0.74) | 8.0 (-3.5 to 26.9) |
| gpt-oss (guard on) | 10 s | 169 | 88 | 22 | layout+pop | 22.8 | 14 to 32 | **in range** | 0.67 (0.40 to 0.85) | 2.2 (-12.0 to 19.7) |
| gpt-oss (guard on) | 10 s | 169 | 88 | 22 | uniform | 12.4 | 6 to 19 | **above** | 0.51 (0.36 to 0.70) | 3.0 (-1.8 to 9.0) |
| gpt-oss (guard on) | 3 s | 169 | 32 | 7 | inside | 4.9 | 1 to 9 | **in range** | 0.57 (0.35 to 0.94) | - |
| gpt-oss (guard on) | 3 s | 169 | 32 | 7 | layout | 6.1 | 2 to 11 | **in range** | 0.53 (0.32 to 0.87) | -0.3 (-2.1 to 1.5) |
| gpt-oss (guard on) | 3 s | 169 | 32 | 7 | layout+pop | 9.2 | 5 to 14 | **in range** | 0.62 (0.39 to 0.88) | 0.3 (-4.6 to 5.1) |
| gpt-oss (guard on) | 3 s | 169 | 32 | 7 | uniform | 4.5 | 1 to 9 | **in range** | 0.52 (0.28 to 0.89) | 0.7 (-0.2 to 1.8) |
| Nemotron | 10 s | 141 | 71 | 15 | inside | 16.5 | 10 to 23 | **in range** | 0.74 (0.61 to 0.89) | - |
| Nemotron | 10 s | 141 | 71 | 15 | layout | 18.3 | 11 to 28 | **in range** | 0.64 (0.52 to 0.78) | -0.2 (-5.7 to 4.9) |
| Nemotron | 10 s | 141 | 71 | 15 | layout+pop | 17.7 | 11 to 27 | **in range** | 0.68 (0.56 to 0.83) | -0.5 (-6.1 to 4.9) |
| Nemotron | 10 s | 141 | 71 | 15 | uniform | 8.5 | 4 to 14 | **above** | 0.71 (0.63 to 0.82) | 2.2 (-7.5 to 10.9) |
| Nemotron | 3 s | 141 | 26 | 5 | inside | 6.1 | 3 to 10 | **in range** | 0.88 (0.62 to 1.00) | - |
| Nemotron | 3 s | 141 | 26 | 5 | layout | 7.0 | 3 to 11 | **in range** | 0.70 (0.40 to 0.88) | 2.1 (-0.7 to 5.5) |
| Nemotron | 3 s | 141 | 26 | 5 | layout+pop | 6.8 | 3 to 11 | **in range** | 0.67 (0.41 to 0.85) | 2.4 (-0.6 to 5.9) |
| Nemotron | 3 s | 141 | 26 | 5 | uniform | 3.7 | 1 to 8 | **in range** | 0.64 (0.33 to 0.83) | 3.5 (-1.6 to 9.0) |
| Qwen | 10 s | 299 | 317 | 66 | inside | 65.6 | 56 to 75 | **in range** | 0.97 (0.95 to 0.99) | - |
| Qwen | 10 s | 299 | 317 | 66 | layout | 43.3 | 32 to 56 | **above** | 0.77 (0.69 to 0.85) | 84.1 (42.3 to 139.7) |
| Qwen | 10 s | 299 | 317 | 66 | layout+pop | 58.9 | 45 to 74 | **in range** | 0.78 (0.68 to 0.86) | 75.5 (38.4 to 124.0) |
| Qwen | 10 s | 299 | 317 | 66 | uniform | 37.6 | 27 to 49 | **above** | 0.73 (0.60 to 0.80) | 97.6 (49.0 to 157.9) |
| Qwen | 3 s | 299 | 102 | 24 | inside | 19.2 | 14 to 25 | **in range** | 0.97 (0.94 to 1.00) | - |
| Qwen | 3 s | 299 | 102 | 24 | layout | 12.7 | 7 to 19 | **above** | 0.83 (0.74 to 0.89) | 28.7 (14.8 to 46.3) |
| Qwen | 3 s | 299 | 102 | 24 | layout+pop | 17.7 | 11 to 26 | **in range** | 0.83 (0.73 to 0.89) | 25.1 (14.4 to 37.4) |
| Qwen | 3 s | 299 | 102 | 24 | uniform | 11.8 | 6 to 18 | **above** | 0.72 (0.52 to 0.81) | 36.2 (19.5 to 56.6) |

Moments dropped before any test: gpt-oss (guard on): 17 fewer than 2 scored jobs; Nemotron: 12 fewer than 2 scored jobs; Qwen: 12 fewer than 2 scored jobs.
